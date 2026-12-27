extends Control
## Minimal Hearthroom Godot 4 starter scene.
## Renders current game-core state and offers 4 actions:
## Step (local command), Ask Oracle (unquoted AI turn), Checkpoint, and Finish (free ending).

var _status_label: Label
var _log_label: RichTextLabel
var _busy: bool = false
var _day := 1
var _light := 3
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
	# mountGodotStarter restores once before mounting the scene.
	_render_state(Hearthroom.get_state())


func _unhandled_key_input(event: InputEvent) -> void:
	if not event is InputEventKey or not event.pressed or event.echo or event.get_modifiers_mask() != 0:
		return
	if event.keycode == KEY_N and not _btn_step.disabled:
		_on_step_pressed()
	elif event.keycode == KEY_S and not _btn_save.disabled:
		_on_save_pressed()
	else:
		return
	get_viewport().set_input_as_handled()


func _build_ui() -> void:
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
	title.text = "Lantern Pier"
	title.add_theme_color_override("font_color", Color("ffdb9a"))
	title.add_theme_font_size_override("font_size", 48)
	vbox.add_child(title)

	_status_label = Label.new()
	_status_label.add_theme_font_size_override("font_size", 28)
	vbox.add_child(_status_label)

	_log_label = RichTextLabel.new()
	_log_label.add_theme_font_size_override("normal_font_size", 26)
	_log_label.custom_minimum_size.y = 235
	_log_label.scroll_following = true
	_log_label.fit_content = false
	vbox.add_child(_log_label)

	var spacer := Control.new()
	spacer.size_flags_vertical = Control.SIZE_EXPAND_FILL
	vbox.add_child(spacer)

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
	btn.custom_minimum_size = Vector2(0, 96)
	btn.add_theme_font_size_override("font_size", 28)
	for mode in ["normal", "hover", "pressed", "disabled"]:
		var panel := StyleBoxFlat.new()
		panel.bg_color = Color("14344c") if mode == "normal" else Color("225771")
		if mode == "disabled":
			panel.bg_color = Color("13283b")
		panel.set_corner_radius_all(14)
		panel.set_border_width_all(2)
		panel.border_color = Color("5388a0")
		btn.add_theme_stylebox_override(mode, panel)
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


func _on_save_result(_req_id: String, result: Dictionary) -> void:
	_set_busy(false)
	_btn_save.text = "Saved" if result.get("ok", false) else "Save failed"


func _render_state(state: Dictionary) -> void:
	var day := int(state.get("day", 1))
	var lantern := int(state.get("lantern", 3))
	var shards := int(state.get("shards", 0))
	_day = day
	_light = lantern
	queue_redraw()
	_btn_save.text = "Checkpoint"
	var locked := Hearthroom.get_locked()
	if not locked.is_empty():
		_status_label.text = "Progress updated elsewhere; reload page."
	else:
		_status_label.text = "Day %d  |  Lantern %d/5  |  Shards %d" % [day, lantern, shards]
	var lines: Array = state.get("log", [])
	_log_label.text = "\n".join(lines.map(func(item): return "- " + str(item)))
	_set_busy(_busy)


# Original vector scene. Draw on state changes and resize, with no gameplay RNG.
func _draw() -> void:
	var w := size.x
	var h := size.y
	var mid := w * 0.5
	var horizon := h * 0.57
	var sun := Vector2(w * 0.68, horizon - 173.0)
	var gold := Color("ffda88")
	draw_rect(Rect2(Vector2.ZERO, size), Color("0d1b33"))
	for i in 160:
		var t := i / 159.0
		var sky := Color("0d1b33").lerp(Color("465398"), t * t)
		sky = sky.lerp(Color("ff9775"), pow(t, 7))
		draw_rect(Rect2(0, horizon * t, w, horizon / 159.0 + 1), sky)
	for i in int(w / 8):
		var star := Vector2(fposmod(i * 317.13, w), fposmod(i * 71.19, horizon * 0.78))
		if star.y > 380 or star.x > 970:
			draw_circle(star, 1.0 + i % 3, Color(1, 0.95, 0.8, 0.52))
	for i in 8:
		draw_circle(sun, 72.0 + i * 11, Color(1, 0.75, 0.55, 0.045))
	draw_circle(sun, 70, Color("ffdfab"))
	for layer in 2:
		var ridge := PackedVector2Array([Vector2(0, horizon)])
		for i in range(0, int(w) + 80, 70):
			var y := 82 + 40 * sin(i * 0.013 + layer * 4) + 30 * sin(i * 0.031)
			ridge.append(Vector2(i, horizon - y * (1.25 - layer * 0.65)))
		ridge.append(Vector2(w + 80, horizon))
		draw_colored_polygon(ridge, Color("544b76") if layer == 0 else Color("263455"))
	for i in int(w / 17):
		var x := i * 17.0
		var roof := horizon - 14 - (i * 47 % 32)
		draw_rect(Rect2(x, roof, 19, horizon - roof), Color("192948"))
		if i % 3:
			draw_rect(Rect2(x + 5, roof + 6, 5, 6), gold)
	var tower := Vector2(w * 0.22, horizon - 157)
	draw_line(tower, tower + Vector2(0, 157), Color("192840"), 32)
	draw_rect(Rect2(tower - Vector2(22, 24), Vector2(44, 33)), gold)
	draw_line(tower - Vector2(30, 24), tower + Vector2(30, -24), Color("172743"), 10)
	draw_circle(tower, 58, Color(1, 0.75, 0.37, 0.12))
	for i in 120:
		var t := i / 119.0
		var y := lerpf(horizon, h, t)
		draw_rect(Rect2(0, y, w, (h - horizon) / 119.0 + 1), Color("397899").lerp(Color("09192b"), sqrt(t)))
		var x := sun.x + sin(i * 6.1) * 22
		draw_rect(Rect2(x - 50, y, 40 + i * 37 % 120, 3), Color(1, 0.7, 0.5, (1 - t) * 0.55))
		draw_rect(Rect2(fposmod(i * 269.5 + _day * 9, w), y, 45 + i % 50, 3), Color(0.5, 0.9, 1, 0.28))
	for i in 18:
		var t := i / 18.0
		var y := horizon + 36 + 550 * t * t
		var half_width := 56 + 560 * t * t
		draw_rect(Rect2(mid - half_width, y, half_width * 2, 3 + 60 * t), Color("684852").lerp(Color("231f36"), t))
	for side in [-1, 1]:
		for i in 4:
			var pole := Vector2(mid + side * (70 + i * i * 27), horizon + 38 + i * i * 28)
			var lamp := pole - Vector2(0, 50 + i * 28)
			draw_line(pole, lamp, Color("0c1b30"), 10 + i * 7)
			var radius := 7.0 + i * 4
			if i < _light:
				for j in 5:
					draw_circle(lamp, radius * (2 + j), Color(1, 0.56, 0.15, 0.08))
			draw_circle(lamp, radius, gold if i < _light else Color("596485"))
