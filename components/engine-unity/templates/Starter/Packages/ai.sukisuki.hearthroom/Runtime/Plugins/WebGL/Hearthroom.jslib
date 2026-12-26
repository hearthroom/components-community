mergeInto(LibraryManager.library, {
  HearthroomRequest: function (id, request) {
    var canvas = Module['canvas'];
    if (!canvas || !canvas.hearthroomRequest) return 0;
    canvas.hearthroomRequest(id, UTF8ToString(request));
    return 1;
  }
});
