// Unity includes this declaration inside its Web framework function. Keep the
// frame scheduler local to that instance, including startup's refresh-rate loop.
// The first frame can be requested before this section of the bundle runs.
var hearthroomFrames;
function requestAnimationFrame(callback) {
  if (hearthroomFrames === undefined) {
    hearthroomFrames = new Set();
    Module.deinitializers.push(function () {
      hearthroomFrames.forEach(function (id) { globalThis.cancelAnimationFrame(id); });
      hearthroomFrames.clear();
      hearthroomFrames = null;
    });
  }
  if (hearthroomFrames === null) return 0;
  var id = globalThis.requestAnimationFrame(function (time) {
    if (hearthroomFrames && hearthroomFrames.delete(id)) callback(time);
  });
  hearthroomFrames.add(id);
  return id;
}

// A browser can keep resume() pending until the first gesture. Closing the
// context on quit releases that promise even when the player never interacted.
var AudioContext = globalThis.AudioContext && class extends globalThis.AudioContext {
  constructor(...args) {
    super(...args);
    Module.deinitializers.push(() => {
      if (this.state !== 'closed') this.close().catch(() => {});
    });
  }
};
