extends Control
## Minimal Hearthroom Godot 4 starter scene.
## Renders current game-core state and offers 4 actions:
## Step (local command), Ask Oracle (unquoted AI turn), Save/Restore, and Finish (free ending).

var _status_label: Label
var _log_label: RichTextLabel
var _busy: bool = false
var _btn_step: Button
var _btn_ai: Button
var _btn_save: Button
var _btn_finish: Button


func _ready() -> void:
	_build_ui()
	Hearthroom.events_received.connect(_on_events)
	Hearthroom.state_rebuilt.connect(_on_state_rebuilt)
	Hearthroom.turn_completed.connect(_on_turn_completed)
	Hearthroom.save_result.connect(_on_save_result)
	var initial_state := Hearthroom.get_state()
	_render_state(initial_state)
	# If the JS launcher did not already restore before mount, restore on boot.
	if Hearthroom.get_turn_no() == 0 and int(initial_state.get("day", 1)) == 1 and int(initial_state.get("shards", 0)) == 0:
		Hearthroom.restore()


func _build_ui() -> void:
	var bg := ColorRect.new()
	bg.color = Color(0.09, 0.11, 0.16, 1.0)
	bg.set_anchors_preset(Control.PRESET_FULL_RECT)
	add_child(bg)

	var margin := MarginContainer.new()
	margin.set_anchors_preset(Control.PRESET_FULL_RECT)
	margin.add_theme_constant_override("margin_left", 24)
	margin.add_theme_constant_override("margin_right", 24)
	margin.add_theme_constant_override("margin_top", 24)
	margin.add_theme_constant_override("margin_bottom", 24)
	add_child(margin)

	var vbox := VBoxContainer.new()
	vbox.add_theme_constant_override("separation", 16)
	margin.add_child(vbox)

	var title := Label.new()
	title.text = "Lantern Pier (Godot 4 Starter)"
	title.add_theme_font_size_override("font_size", 28)
	vbox.add_child(title)

	_status_label = Label.new()
	_status_label.add_theme_font_size_override("font_size", 20)
	vbox.add_child(_status_label)

	_log_label = RichTextLabel.new()
	_log_label.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_log_label.fit_content = false
	vbox.add_child(_log_label)

	var actions := GridContainer.new()
	actions.columns = 2
	actions.add_theme_constant_override("h_separation", 12)
	actions.add_theme_constant_override("v_separation", 12)
	vbox.add_child(actions)

	_btn_step = _make_button("Step North", _on_step_pressed)
	_btn_ai = _make_button("Ask Oracle (AI)", _on_ai_pressed)
	_btn_save = _make_button("Checkpoint", _on_save_pressed)
	_btn_finish = _make_button("End Run", _on_finish_pressed)
	actions.add_child(_btn_step)
	actions.add_child(_btn_ai)
	actions.add_child(_btn_save)
	actions.add_child(_btn_finish)


func _make_button(label: String, handler: Callable) -> Button:
	var btn := Button.new()
	btn.text = label
	btn.custom_minimum_size = Vector2(0, 56)
	btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	btn.pressed.connect(handler)
	return btn


func _set_busy(next: bool) -> void:
	_busy = next
	var state := Hearthroom.get_state()
	var ended := bool(state.get("ended", false))
	var locked := not Hearthroom.get_locked().is_empty()
	_btn_step.disabled = _busy or ended or locked
	_btn_ai.disabled = _busy or ended or locked
	_btn_save.disabled = _busy or locked
	_btn_finish.disabled = _busy or ended or locked


func _on_step_pressed() -> void:
	Hearthroom.dispatch("step", {"direction": "north"})
	_render_state(Hearthroom.get_state())


func _on_ai_pressed() -> void:
	_set_busy(true)
	Hearthroom.run_turn([{"step": "ask_oracle", "input": {"prompt": "Listen to the harbor bell."}}])


func _on_save_pressed() -> void:
	_set_busy(true)
	Hearthroom.checkpoint({"scene": "pier"})


func _on_finish_pressed() -> void:
	Hearthroom.dispatch("finish", {})
	_render_state(Hearthroom.get_state())


func _on_events(_events: Array) -> void:
	_render_state(Hearthroom.get_state())


func _on_state_rebuilt(state: Dictionary) -> void:
	_render_state(state)
	_set_busy(false)


func _on_turn_completed(_req_id: String, result: Dictionary) -> void:
	var next_state = result.get("state", Hearthroom.get_state())
	if next_state is Dictionary:
		_render_state(next_state)
	_set_busy(false)


func _on_save_result(_req_id: String, _result: Dictionary) -> void:
	_set_busy(false)


func _render_state(state: Dictionary) -> void:
	var day := int(state.get("day", 1))
	var lantern := int(state.get("lantern", 3))
	var shards := int(state.get("shards", 0))
	var locked := Hearthroom.get_locked()
	if not locked.is_empty():
		_status_label.text = "Progress updated elsewhere; reload page."
	else:
		_status_label.text = "Day %d  |  Lantern %d/5  |  Shards %d" % [day, lantern, shards]
	var lines: Array = state.get("log", [])
	_log_label.text = "\n".join(lines.map(func(item): return "- " + str(item)))
	_set_busy(_busy)
