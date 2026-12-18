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

const _BRIDGE_GLOBAL := "__hearthroomGodot"

var _bridge: Variant = null
var _callbacks: Array = []
var _req_seq: int = 0
var _stub_state: Dictionary = {}
var _stub_turn_no: int = 0


func _ready() -> void:
	if is_web_platform():
		_attach_web_bridge()


func _exit_tree() -> void:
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

	_bridge.registerCallbacks(cb_map)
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
