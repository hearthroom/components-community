// const {put, show} = layers(T, scene)
// put(1, 沒整過的坡, {to: 4}); put(5, 整好的坡); put(2, 水, {plain: true}); put(3, 小徑, {to: 6}); put(7, 石階)
// 最後 show(view)：視角叫 step1、step2…，其他名字（today、wide、near）都是全部蓋好的樣子。
// 換掉舊東西：第 7 步用石階換掉小徑，就是 put(3, 小徑, {to: 6}) 和 put(7, 石階)
// 一組東西只能一起出現、一起消失，所以之後會被換掉的那一件，要自己放一組。燈和天色不歸這裡管，直接加進 scene。
export function layers(T, scene) {
  const all = [], fresh = new T.MeshLambertMaterial({color: 0xe08a45, side: T.DoubleSide})
  return {
    // from：第幾步出現。to：最後還看得到的那一步（含），寫了就不會出現在最後那張。plain：新加的時候也不變橘，標了反而看不清楚的都可以用，例如地、水、大片的林子。
    put(from, thing, {to = Infinity, plain = false} = {}) {
      if (all.some(a => a.thing === thing)) throw Error('同一件東西放了兩次。前後長得不一樣，就做成兩件')
      scene.add(thing); all.push({from, to, plain, thing}); return thing
    },
    show(view) {
      const n = +String(view ?? '').replace('step', '') || undefined
      for (const {from, to, plain, thing} of all) {
        thing.visible = n === undefined ? to === Infinity : from <= n && n <= to
        thing.traverse(o => { if (!o.isMesh) return; o.userData.own ??= o.material; o.material = from === n && !plain ? fresh : o.userData.own })
      }
    }
  }
}
