mergeInto(LibraryManager.library, {
  HearthroomStage: function (op, id, key, json, flags) {
    var canvas = Module['canvas'];
    if (!canvas || !canvas.hearthroomStage) return 0;
    return canvas.hearthroomStage(UTF8ToString(op), id, UTF8ToString(key), UTF8ToString(json), flags);
  },
  HearthroomRoomGame: function () {
    return Module['canvas'] && Module['canvas'].hearthroomRoomGame ? 1 : 0;
  },
  HearthroomCompact: function () {
    return Module['canvas'] && Module['canvas'].hearthroomCompact ? 1 : 0;
  },
  HearthroomInput: function (consume) {
    var canvas = Module['canvas'];
    return canvas && canvas.hearthroomInput ? canvas.hearthroomInput(consume) : -1;
  },
  HearthroomTone: function (hz, ms) {
    var canvas = Module['canvas'];
    if (canvas && canvas.hearthroomTone) canvas.hearthroomTone(hz, ms);
  },
  HearthroomRequest: function (id, request) {
    var canvas = Module['canvas'];
    if (!canvas || !canvas.hearthroomRequest) return 0;
    canvas.hearthroomRequest(id, UTF8ToString(request));
    return 1;
  }
});
