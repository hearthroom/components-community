class_name HearthroomBridge
extends Node
## Autoload bridge connecting Godot 4.3+ Web exports to official/game-core via JavaScriptBridge.
##
## Rules:
## - Single-threaded Web export only (Thread Support disabled).
## - All state mutations flow through `dispatch()` so Node replay and browser execution agree.
## - AI turns call `run_turn(steps)` directly with no upfront quote barrier or charge estimates.
## - On non-Web platforms (desktop editor preview), falls back to a local stub so scenes run cleanly.

signal events_received(events: Array)
signal state_rebuilt(state: Dictionary)
signal turn_step(row: Dictionary)
signal turn_completed(req_id: String, result: Dictionary)
signal save_result(req_id: String, result: Dictionary)
signal paused_changed(paused: bool)
signal muted_changed(muted: bool)
signal capability_missing(info: Dictionary)
signal text_editing_changed(editing: bool)

const _BRIDGE_GLOBAL := "__hearthroomGodot"

var _bridge: Variant = null
var _callbacks: Array = []
var _req_seq: int = 0
var _stub_state: Dictionary = {}
var _stub_turn_no: int = 0
var _stage_version := 0
var _requests := {}
var _subscriptions := {}
var _text_handler := Callable()
var _text_editing := false


func _ready() -> void:
	if is_web_platform():
		_attach_web_bridge()


func _exit_tree() -> void:
	for token in _subscriptions.keys():
		unsubscribe(token)
	close_text_input()
	hide_text()
	for request in _requests.values():
		_watch_exit(request.done, request.cleanup, false)
	_requests.clear()
	_stage_version = 0
	_callbacks.clear()
	_bridge = null


func is_web_platform() -> bool:
	return OS.has_feature("web")


func is_connected_to_host() -> bool:
	return _bridge != null


func _attach_web_bridge() -> void:
	_bridge = JavaScriptBridge.get_interface(_BRIDGE_GLOBAL)
	if _bridge == null:
		push_warning("HearthroomBridge: global %s not found; running in standalone stub mode." % _BRIDGE_GLOBAL)
		return

	var cb_events = JavaScriptBridge.create_callback(_js_on_events)
	var cb_rebuild = JavaScriptBridge.create_callback(_js_on_rebuild)
	var cb_turn_step = JavaScriptBridge.create_callback(_js_on_turn_step)
	var cb_turn_completed = JavaScriptBridge.create_callback(_js_on_turn_completed)
	var cb_save_result = JavaScriptBridge.create_callback(_js_on_save_result)
	var cb_paused = JavaScriptBridge.create_callback(_js_on_paused)
	var cb_muted = JavaScriptBridge.create_callback(_js_on_muted)
	var cb_cap = JavaScriptBridge.create_callback(_js_on_capability_missing)
	_callbacks = [
		cb_events,
		cb_rebuild,
		cb_turn_step,
		cb_turn_completed,
		cb_save_result,
		cb_paused,
		cb_muted,
		cb_cap,
	]

	var cb_map = JavaScriptBridge.create_object("Object")
	cb_map.onEvents = cb_events
	cb_map.onRebuild = cb_rebuild
	cb_map.onTurnStep = cb_turn_step
	cb_map.onTurnCompleted = cb_turn_completed
	cb_map.onSaveResult = cb_save_result
	cb_map.onPaused = cb_paused
	cb_map.onMuted = cb_muted
	cb_map.onCapabilityMissing = cb_cap

	var cb_platform = JavaScriptBridge.create_callback(_js_on_platform)
	cb_map.onPlatformJson = cb_platform
	var cb_text = JavaScriptBridge.create_callback(_js_on_text)
	cb_map.onTextEventJson = cb_text
	var cb_editing = JavaScriptBridge.create_callback(_js_on_editing)
	cb_map.onTextEditing = cb_editing
	var cb_text_reset = JavaScriptBridge.create_callback(_js_on_text_reset)
	cb_map.onTextReset = cb_text_reset
	_callbacks.append_array([cb_platform, cb_text, cb_editing, cb_text_reset])
	_bridge.registerCallbacks(cb_map)
	if _bridge.bridgeVersion != null:
		_stage_version = int(_bridge.bridgeVersion())
	_bridge.notifyReady()


func get_state() -> Dictionary:
	if _bridge == null:
		return _stub_state.duplicate(true)
	var parsed = _parse_json(str(_bridge.getStateJson()))
	return parsed if parsed is Dictionary else {}


func get_turn_no() -> int:
	if _bridge == null:
		return _stub_turn_no
	return int(_bridge.getTurnNo())


func get_locked() -> String:
	if _bridge == null:
		return ""
	return str(_bridge.getLocked())


func get_capabilities() -> Dictionary:
	if _bridge == null:
		return {"contexts": false, "cardTools": false, "saves": false, "archive": false, "shared": false}
	var parsed = _parse_json(str(_bridge.getCapabilitiesJson()))
	return parsed if parsed is Dictionary else {}


func dispatch(command: String, args: Dictionary = {}) -> Dictionary:
	if _bridge == null:
		var ev := [{"type": "stub:" + command, "args": args}]
		events_received.emit(ev)
		return {"ok": true, "events": ev}
	var raw := str(_bridge.dispatchJson(command, JSON.stringify(args)))
	var parsed = _parse_json(raw)
	return parsed if parsed is Dictionary else {"ok": false, "error": "Invalid bridge response"}


func run_turn(steps: Array) -> String:
	var req_id := _next_req_id("turn")
	if _bridge == null:
		_stub_turn_no += 1
		call_deferred("_emit_stub_turn", req_id)
		return req_id
	var ack = _parse_json(str(_bridge.runTurnJson(req_id, JSON.stringify(steps))))
	if ack is Dictionary and ack.get("accepted", false) == false:
		call_deferred("emit_signal", "turn_completed", req_id, {
			"ok": false,
			"error": str(ack.get("error", "Turn rejected")),
		})
	return req_id


func get_pending() -> Variant:
	if _bridge == null:
		return null
	return _parse_json(str(_bridge.getPendingJson()))


func resume_pending(manual: bool = false) -> String:
	var req_id := _next_req_id("resume")
	if _bridge == null:
		call_deferred("emit_signal", "turn_completed", req_id, {"ok": true, "resumed": false, "rows": []})
		return req_id
	var ack = _parse_json(str(_bridge.resumePendingJson(req_id, manual)))
	if ack is Dictionary and ack.get("accepted", false) == false:
		call_deferred("emit_signal", "turn_completed", req_id, {
			"ok": false,
			"error": str(ack.get("error", "Resume rejected")),
		})
	return req_id


func cancel_turn() -> void:
	if _bridge != null:
		_bridge.cancelTurn()


func checkpoint(transient: Dictionary = {}, label: String = "") -> String:
	var req_id := _next_req_id("save")
	if _bridge == null:
		call_deferred("emit_signal", "save_result", req_id, {"ok": true})
		return req_id
	var data := {}
	if not label.is_empty():
		data["label"] = label
	if not transient.is_empty():
		data["transient"] = transient
	var payload := "" if data.is_empty() else JSON.stringify(data)
	var ack = _parse_json(str(_bridge.checkpointJson(req_id, payload)))
	if ack is Dictionary and ack.get("accepted", false) == false:
		call_deferred("emit_signal", "save_result", req_id, {
			"ok": false,
			"error": str(ack.get("error", "Checkpoint rejected")),
		})
	return req_id


func restore() -> String:
	var req_id := _next_req_id("restore")
	if _bridge == null:
		call_deferred("emit_signal", "save_result", req_id, {"ok": true, "state": _stub_state.duplicate(true)})
		return req_id
	var ack = _parse_json(str(_bridge.restoreJson(req_id)))
	if ack is Dictionary and ack.get("accepted", false) == false:
		call_deferred("emit_signal", "save_result", req_id, {
			"ok": false,
			"error": str(ack.get("error", "Restore rejected")),
		})
	return req_id


func _next_req_id(prefix: String) -> String:
	_req_seq += 1
	return "%s_%d" % [prefix, _req_seq]


func _emit_stub_turn(req_id: String) -> void:
	turn_completed.emit(req_id, {
		"ok": true,
		"rows": [],
		"state": _stub_state.duplicate(true),
		"turnNo": _stub_turn_no,
	})


func _parse_json(raw: String) -> Variant:
	if raw.is_empty():
		return null
	var json := JSON.new()
	if json.parse(raw) != OK:
		return null
	return json.data


func _js_on_events(args: Array) -> void:
	if args.size() < 1:
		return
	var parsed = _parse_json(str(args[0]))
	if parsed is Array:
		events_received.emit(parsed)


func _js_on_rebuild(args: Array) -> void:
	if args.size() < 1:
		return
	var parsed = _parse_json(str(args[0]))
	if parsed is Dictionary:
		state_rebuilt.emit(parsed)


func _js_on_turn_step(args: Array) -> void:
	if args.size() < 1:
		return
	var parsed = _parse_json(str(args[0]))
	if parsed is Dictionary:
		turn_step.emit(parsed)


func _js_on_turn_completed(args: Array) -> void:
	if args.size() < 2:
		return
	var req_id := str(args[0])
	var parsed = _parse_json(str(args[1]))
	if parsed is Dictionary:
		turn_completed.emit(req_id, parsed)


func _js_on_save_result(args: Array) -> void:
	if args.size() < 2:
		return
	var req_id := str(args[0])
	var parsed = _parse_json(str(args[1]))
	if parsed is Dictionary:
		save_result.emit(req_id, parsed)


func _js_on_paused(args: Array) -> void:
	if args.size() < 1:
		return
	paused_changed.emit(bool(args[0]))


func _js_on_muted(args: Array) -> void:
	if args.size() < 1:
		return
	muted_changed.emit(bool(args[0]))


func _js_on_capability_missing(args: Array) -> void:
	if args.size() < 1:
		return
	var parsed = _parse_json(str(args[0]))
	if parsed is Dictionary:
		capability_missing.emit(parsed)


## Stage calls are independent from deterministic game commands. Call a
## gesture-sensitive action here directly from the input handler, never deferred.
func has_stage_bridge() -> bool:
	return _bridge != null and _stage_version == 1


# Godot can stringify resources, non-string keys and non-finite numbers into
# different values. Reject those before sending anything, including a paid call.
func _json_safe(value: Variant, parents: Array) -> bool:
	match typeof(value):
		TYPE_NIL, TYPE_BOOL, TYPE_STRING:
			return true
		TYPE_INT:
			return value >= -9007199254740991 and value <= 9007199254740991
		TYPE_FLOAT:
			return is_finite(value)
		TYPE_ARRAY, TYPE_DICTIONARY:
			for ancestor in parents:
				if is_same(ancestor, value):
					return false
			parents.append(value)
			for item in value:
				if value is Dictionary and not item is String:
					return false
				if not _json_safe(value[item] if value is Dictionary else item, parents):
					return false
			parents.pop_back()
			return true
	return false


func _local_failure(id: String, code: String) -> void:
	_finish(id, {"ok": false, "code": code, "json": "null"})


func call_platform(method: String, params: Dictionary, done: Callable, on_delta: Callable = Callable(), managed: bool = false) -> String:
	var id := _next_req_id("platform")
	var cleanup := func(): _requests.erase(id)
	_requests[id] = {"done": done, "delta": on_delta, "cleanup": cleanup}
	_watch_exit(done, cleanup, true)
	if not has_stage_bridge():
		_local_failure.call_deferred(id, "NOT_SUPPORTED")
	elif not _json_safe(params, []):
		_local_failure.call_deferred(id, "INVALID_ARGS")
	elif not _bridge.callPlatformJson(id, method, JSON.stringify(params, "", false, true), on_delta.is_valid(), managed):
		_local_failure.call_deferred(id, "ROUTE_CHANGED")
	return id


## true only acknowledges the stop intent. Wait for the terminal reply.
func cancel_request(id: String) -> bool:
	return has_stage_bridge() and _requests.has(id) and bool(_bridge.cancelPlatformRequest(id))


func run_context(context: String, vars: Dictionary, options: Dictionary, done: Callable, on_delta: Callable = Callable()) -> String:
	return call_platform("context.run", {"id": context, "vars": vars, "options": options}, done, on_delta)


func pick_model(context: String, done: Callable, options: Dictionary = {}) -> String:
	return call_platform("context.pickModel", {"id": context, "options": options}, done)


func open_budget(max_charge: int, key: String, done: Callable) -> String:
	return call_platform("batch.open", {"options": {"maxCharge": max_charge, "idempotencyKey": key}}, done, Callable(), true)


func close_budget(batch_id: String, done: Callable) -> String:
	return call_platform("batch.close", {"batchId": batch_id}, done)


func _live(handler: Callable) -> bool:
	if not handler.is_valid():
		return false
	var receiver := handler.get_object()
	return not receiver is Node or (receiver.is_inside_tree() and not receiver.is_queued_for_deletion())


func _finish(id: String, packet: Dictionary) -> void:
	var request: Dictionary = _requests.get(id, {})
	_requests.erase(id)
	if request.is_empty():
		return
	var done: Callable = request.done
	_watch_exit(done, request.cleanup, false)
	if _live(done):
		done.call(packet)


func _js_on_platform(args: Array) -> void:
	if args.is_empty():
		return
	var packet: Variant = _parse_json(str(args[0]))
	if not packet is Dictionary:
		return
	var id := str(packet.get("id", ""))
	match packet.get("op"):
		"done":
			_finish(id, packet)
		"delta":
			var handler: Callable = _requests.get(id, {}).get("delta", Callable())
			if _live(handler):
				handler.call(packet.piece, packet.text)
		"event":
			for token in _subscriptions.keys():
				var sub: Dictionary = _subscriptions.get(token, {})
				if sub.get("name") == packet.name:
					if _live(sub.handler):
						sub.handler.call(_parse_json(packet.json))
					else:
						unsubscribe(token)


func _watch_exit(handler: Callable, cleanup: Callable, watch: bool) -> void:
	if not handler.is_valid():
		return
	var receiver := handler.get_object()
	if not receiver is Node:
		return
	if watch:
		receiver.tree_exiting.connect(cleanup, CONNECT_ONE_SHOT)
	elif receiver.tree_exiting.is_connected(cleanup):
		receiver.tree_exiting.disconnect(cleanup)


func _listens(event: String) -> bool:
	for sub in _subscriptions.values():
		if sub.name == event:
			return true
	return false


## Returns a local subscription token or an empty string when unavailable.
func subscribe(event: String, handler: Callable) -> String:
	if not has_stage_bridge() or not _live(handler):
		return ""
	var token := _next_req_id("sub")
	var first := not _listens(event)
	# Signal connections compare the underlying method, not bound arguments.
	var cleanup := func(): unsubscribe(token)
	_subscriptions[token] = {"name": event, "handler": handler, "cleanup": cleanup}
	_watch_exit(handler, cleanup, true)
	if first and not _bridge.subscribePlatform(event):
		_subscriptions.erase(token)
		_watch_exit(handler, cleanup, false)
		return ""
	return token


func unsubscribe(token: String) -> void:
	if not _subscriptions.has(token):
		return
	var sub: Dictionary = _subscriptions[token]
	_subscriptions.erase(token)
	_watch_exit(sub.handler, sub.cleanup, false)
	if has_stage_bridge() and not _listens(sub.name):
		_bridge.unsubscribePlatform(sub.name)


## Optional native input. A change is never a submission.
func open_text_input(options: Dictionary, handler: Callable) -> bool:
	if not has_stage_bridge() or not _live(handler) or not _json_safe(options, []):
		return false
	close_text_input()
	_text_handler = handler
	_watch_exit(handler, close_text_input, true)
	if _bridge.openTextInputJson(JSON.stringify(options)):
		return true
	_forget_text()
	return false


func _forget_text() -> void:
	_watch_exit(_text_handler, close_text_input, false)
	_text_handler = Callable()


func close_text_input() -> void:
	_forget_text()
	if has_stage_bridge():
		_bridge.closeTextInput()


func is_text_editing() -> bool:
	return _text_editing


func _js_on_editing(args: Array) -> void:
	_text_editing = bool(args[0])
	text_editing_changed.emit(_text_editing)


func _js_on_text_reset(_args: Array) -> void:
	_forget_text()


func _js_on_text(args: Array) -> void:
	var event: Variant = _parse_json(str(args[0]))
	if not event is Dictionary:
		return
	var handler := _text_handler
	if event.type != "change":
		_forget_text()
	if _live(handler):
		handler.call(event)


func show_text(text: String, position: String = "top") -> bool:
	return has_stage_bridge() and bool(_bridge.showText(text, position))


func hide_text() -> void:
	if has_stage_bridge():
		_bridge.hideText()
