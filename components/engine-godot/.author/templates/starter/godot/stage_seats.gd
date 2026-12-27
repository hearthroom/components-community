extends Control

const SEATS := ["A", "B", "C"]
const SAVE_KEY := "stage-seats-logbook"

var scenario: Dictionary
var status: Label
var available := false
var running := false
var stopped := false
var request := ""
var route_subscription := ""
var epoch := 0
var accumulated_input := true

func _enter_tree() -> void:
	accumulated_input = Input.use_accumulated_input
	# Keep a browser pointer event active when the model picker opens.
	Input.use_accumulated_input = false

func _ready() -> void:
	var center := CenterContainer.new()
	center.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(center)
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	var column := VBoxContainer.new()
	column.custom_minimum_size.x = 600
	column.add_theme_constant_override("separation", 14)
	center.add_child(column)
	status = Label.new()
	status.add_theme_font_size_override("font_size", 30)
	status.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	status.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	column.add_child(status)
	_add_button(column, "Start three witnesses", _run_round)
	_add_button(column, "Choose witness A model", _choose_model)
	_add_button(column, "Restore saved result", _restore)
	_add_button(column, "Stop after the current request", _stop)
	var raw: Variant = JSON.parse_string(FileAccess.get_file_as_string("res://stage-seats-case.json"))
	if raw is Dictionary:
		scenario = raw
	_message("Checking Stage features.")
	route_subscription = Hearthroom.subscribe("conversation:switch", _route_changed)
	var result := await _call("capabilities", {})
	var caps: Variant = result.get("value")
	available = result.ok and caps is Dictionary and caps.get("contexts", false) and caps.get("channels", false) and scenario.get("clues", []).size() == 3
	_message("Hear three witnesses, then see how they vote." if available else "Offline clues: bell, ticket and slow clock. C moved the logbook.")

func _exit_tree() -> void:
	Input.use_accumulated_input = accumulated_input
	if not route_subscription.is_empty():
		Hearthroom.unsubscribe(route_subscription)

func _route_changed(_value: Variant) -> void:
	epoch += 1
	running = false
	request = ""
	_message("Conversation changed. Open the logbook again in the new conversation.")

func _message(text: String) -> void:
	status.text = text
	Hearthroom.show_text(text)

func _add_button(column: VBoxContainer, text: String, callback: Callable) -> void:
	var button := Button.new()
	button.text = text
	button.custom_minimum_size.y = 84
	button.add_theme_font_size_override("font_size", 32)
	button.pressed.connect(callback)
	column.add_child(button)

# Keep Stop reachable. Only the preview is shortened, never the channel event.
static func _stream_preview(text: String) -> String:
	const LIMIT := 36
	var preview := "…" + text.right(LIMIT - 1) if text.length() > LIMIT else text
	return preview.replace("\n", " ").replace("\r", " ").replace("\t", " ").replace("\u2028", " ").replace("\u2029", " ").replace("\u0085", " ")

func _call(method: String, args: Dictionary, stream := false) -> Dictionary:
	# A synchronous failure can arrive before call_platform returns.
	var result := {"ready": false, "ok": false}
	var stamp := epoch
	var delta := Callable()
	if stream:
		delta = func(_piece: String, text: String) -> void:
			if stamp == epoch and not stopped:
				_message(_stream_preview(text))
	request = Hearthroom.call_platform(method, args, func(reply: Dictionary) -> void:
		result["ready"] = true
		result["ok"] = reply.ok
		result["code"] = reply.code
		result["value"] = JSON.parse_string(reply.json)
	, delta)
	while not result.ready:
		if stamp != epoch:
			return {"ok": false, "code": "ROUTE_CHANGED"}
		await get_tree().process_frame
	if stamp != epoch:
		return {"ok": false, "code": "ROUTE_CHANGED"}
	request = ""
	return result

func _stop() -> void:
	if running:
		stopped = true
		if not request.is_empty():
			Hearthroom.cancel_request(request)

func _choose_model() -> void:
	if not available or running:
		return
	# Begin the SDK call synchronously inside the button callback.
	var result := await _call("context.pickModel", {"id": "seat_a"})
	if result.code != "ROUTE_CHANGED":
		_message(result.code if not result.ok else "Model unchanged." if result.value == null else "Model selected for witness A.")

func _continue(result: Dictionary, stamp: int) -> bool:
	if stamp != epoch:
		return false
	if result.ok and not stopped:
		return true
	_finish("The round stopped." if stopped else result.code)
	return false

func _finish(text: String) -> void:
	running = false
	_message(text)

func _event(kind: String, speaker: String, audience: String, text: String) -> Dictionary:
	return {"kind": kind, "speaker": speaker, "audience": [audience], "text": text}

func _resolved(result: Dictionary) -> bool:
	return result.value is Dictionary and result.value.get("status") == "complete" and result.value.get("settled", false)

func _run_round() -> void:
	if not available or running:
		return
	running = true
	stopped = false
	var stamp := epoch
	var instance := "witness-" + str(int(Time.get_unix_time_from_system() * 1000)) + "-" + str(Time.get_ticks_usec())
	var result := await _call("save.get", {"key": SAVE_KEY})
	if not _continue(result, stamp):
		return
	var previous: String = result.value.get("token", "") if result.value is Dictionary else ""
	# This example uses a dedicated conversation and replaces its own stream.
	result = await _call("channel.restore", {"token": null})
	if not _continue(result, stamp):
		return
	var events := [_event("brief", "Host", "all", scenario.brief)]
	for clue in scenario.clues:
		events.append(_event("clue", "Host", clue.seat, clue.marker + " " + clue.text))
	result = await _call("channel.append", {"events": events})
	if not _continue(result, stamp):
		return

	for seat in SEATS:
		result = await _call("context.run", {
			"id": "seat_" + seat.to_lower(), "vars": {"task": "Give your public statement."},
			"options": {"instance": instance},
		}, true)
		if not _continue(result, stamp):
			return
		if not _resolved(result) or result.value.get("text", "").strip_edges().is_empty():
			_finish("No complete statement.")
			return
		result = await _call("channel.append", {"events": [_event("speech", seat, "all", result.value.text)]})
		if not _continue(result, stamp):
			return

	var votes := [0, 0, 0]
	for seat in SEATS:
		result = await _call("context.run", {
			"id": "seat_" + seat.to_lower(), "vars": {"task": "Vote for A, B or C."},
			"options": {"instance": instance, "tool": "seat_vote"},
		})
		if not _continue(result, stamp):
			return
		var ballot: Variant = result.value.get("toolCall") if _resolved(result) else null
		var target := -1
		if ballot is Dictionary and ballot.get("valid", false) and ballot.get("name") == "seat_vote" and ballot.get("args") is Dictionary:
			target = SEATS.find(ballot.args.get("target"))
		if target < 0:
			_finish("Vote unavailable. Choose a model that supports tools.")
			return
		votes[target] += 1

	var summary := "Votes  A %d   B %d   C %d. C moved the logbook." % votes
	result = await _call("channel.checkpoint", {})
	if stamp != epoch:
		return
	var value: Variant = result.get("value")
	var token: String = value.get("token", "") if result.ok and value is Dictionary else ""
	if stopped and not token.is_empty() and token != previous:
		# No save write was sent. Release only the unused new checkpoint.
		await _call("channel.unpin", {"token": token})
		if stamp == epoch:
			_finish("The round stopped.")
		return
	if not _continue(result, stamp):
		return
	if token.is_empty():
		_finish("Could not keep this result.")
		return
	# A failed or interrupted write may have committed. Keep both tokens until readback.
	result = await _call("save.set", {"key": SAVE_KEY, "value": {"token": token, "summary": summary}})
	if not _continue(result, stamp):
		return
	if not previous.is_empty() and previous != token:
		await _call("channel.unpin", {"token": previous})
	if stamp == epoch:
		_finish(summary)

func _restore() -> void:
	if not available or running:
		return
	running = true
	stopped = false
	var stamp := epoch
	var result := await _call("save.get", {"key": SAVE_KEY})
	if not _continue(result, stamp):
		return
	var save: Variant = result.value
	if not save is Dictionary or save.get("token", "").is_empty():
		_finish("No completed round is saved.")
		return
	result = await _call("channel.restore", {"token": save.token})
	if _continue(result, stamp):
		_finish(save.summary)
