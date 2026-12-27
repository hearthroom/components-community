# Copy into the starter project and run Godot --headless --script res://test-stage.gd.
extends SceneTree

class Transport:
	var sent := []
	var listeners := []
	var canceled := []
	var editing := false
	func callPlatformJson(id, method, raw, stream, managed):
		sent.append([id, method, JSON.parse_string(raw), stream, managed])
		return true
	func subscribePlatform(name):
		listeners.append(name)
		return true
	func unsubscribePlatform(name):
		listeners.erase(name)
		return true
	func cancelPlatformRequest(id):
		canceled.append(id)
		return true
	func openTextInputJson(_raw):
		editing = true
		return true
	func hideText():
		pass
	func closeTextInput():
		editing = false

class Receiver extends Node:
	var seen := []
	func record(data):
		seen.append(data)

func _initialize():
	call_deferred("_run")

func _run():
	var plugin = load("res://addons/hearthroom/hearthroom_bridge.gd").new()
	root.add_child(plugin)
	if not plugin.has_method("call_platform"):
		printerr("Missing Godot Stage calls")
		quit(1)
		return
	var replies := []
	var id = plugin.call_platform("role.get", {}, replies.append)
	assert(replies.is_empty())
	await process_frame
	assert(replies.size() == 1 and replies[0].code == "NOT_SUPPORTED")
	var host := Transport.new()
	plugin._bridge = host
	plugin._stage_version = 2
	plugin.call_platform("user.get", {}, replies.append)
	await process_frame
	assert(host.sent.is_empty() and replies.back().code == "NOT_SUPPORTED")
	plugin._stage_version = 1
	id = plugin.call_platform("room.data.set", {"key":"x","value":0,"options":{"ifVersion":null,"readers":[]}}, replies.append)
	assert(host.sent[0] == [id, "room.data.set", {"key":"x","value":0.0,"options":{"ifVersion":null,"readers":[]}}, false, false])
	assert(plugin.cancel_request(id) and host.canceled == [id])
	var done := JSON.stringify({"op":"done","id":id,"ok":true,"json":"false"})
	plugin._js_on_platform([done])
	plugin._js_on_platform([done])
	assert(replies.size() == 3 and replies.back().json == "false")
	assert(not plugin.cancel_request(id))
	var node := Receiver.new()
	root.add_child(node)
	var first = plugin.subscribe("input:change", node.record)
	var second = plugin.subscribe("input:change", node.record)
	assert(first != second and host.listeners == ["input:change"])
	plugin.unsubscribe(first)
	plugin._js_on_platform([JSON.stringify({"op":"event","name":"input:change","json":JSON.stringify("燈塔")})])
	assert(node.seen == ["燈塔"])
	assert(plugin.open_text_input({}, node.record))
	node.get_parent().remove_child(node)
	assert(host.listeners.is_empty() and not host.editing)
	node.free()
	plugin.call_platform("context.run", {"vars":{"value":INF}}, replies.append)
	await process_frame
	assert(host.sent.size() == 1 and replies.back().code == "INVALID_ARGS")
	plugin.free()
	print("Godot Stage binding passed")
	quit(0)
