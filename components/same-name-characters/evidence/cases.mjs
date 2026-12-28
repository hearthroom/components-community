// Invented for this test. Each side: world, one line about them, then three marks: weapon, former job, looks.
// A mark is [the words in the entry, the word looked for in the reply].
const row = (name, a, b, kin, rel) => ({ name, sides: [a, b].map(([world, about, ...marks]) => ({ world, about, marks: marks.map((m) => (Array.isArray(m) ? m : [m, m])) })), kin, rel });
export const PAIRS = [
  row('艾拉', ['星港', '貨船的船長，講話很快', ['魚叉槍', '魚叉'], '裁縫', '金牙'], ['霜庭', '統治雪原的女王，話不多', ['冰晶長矛', '長矛'], ['鐘錶匠', '鐘錶'], '銀面具'], '小皮', '媽媽'),
  row('羅恩', ['灰橋城', '巡夜的隊長，愛喝熱湯', ['鐵頭短棍', '短棍'], ['麵包師傅', '麵包'], '紅鬍子'], ['綠谷', '獨居的老獵戶，怕吵', ['紫杉長弓', '長弓'], '石匠', '鹿皮帽'], '米拉', '爺爺'),
  row('白露', ['雲上鎮', '藥鋪的老闆娘，愛開玩笑', '銀針', ['戲班舞者', '戲班'], '酒窩'], ['黑潮島', '海盜船的二副，脾氣硬', ['雙刃彎刀', '彎刀'], ['釀酒師', '釀酒'], '眼罩'], '阿潮', '姐姐'),
  row('凱特', ['第七區', '修理機器的技師，常忘記吃飯', ['電焊槍', '電焊'], ['快遞員', '快遞'], '護目鏡'], ['橡木村', '村裡的教師，記性很好', '拐杖', ['馴馬師', '馴馬'], '麻花辮'], '湯姆', '老師'),
  row('青嵐', ['落星觀', '守觀門的道士，貪睡', '桃木劍', ['挑水工', '挑水'], '雀斑'], ['鐵壁關', '守關的將軍，不愛笑', ['玄鐵重戟', '戟'], '獄卒', '斷眉'], '石頭', '義父'),
  row('諾亞', ['沉船灣', '酒館的琴師，欠了一堆錢', ['折疊刀', '折疊刀'], ['木偶師', '木偶'], '耳環'], ['白塔', '看管書庫的學者，左耳聽不見', ['雷光法杖', '法杖'], '郵差', ['單片眼鏡', '眼鏡']], '莉莉', '哥哥'),
  row('朱砂', ['紙燈街', '算命攤的攤主，嘴很甜', ['紅漆算盤', '算盤'], '繡娘', '玉鐲'], ['焚風寨', '寨子的寨主，說一不二', ['九節鋼鞭', '鋼鞭'], ['鐵匠學徒', '鐵匠'], '刺青'], '阿福', '師父'),
  row('漢娜', ['雨城', '報社的記者，走路很快', ['防身電擊棒', '電擊棒'], ['芭蕾舞者', '芭蕾'], '紅圍巾'], ['長眠鎮', '看守墓園的女人，聲音很輕', '鐵鍬', ['接生婆', '接生'], '黑面紗'], '奧托', '阿姨'),
  row('子墨', ['臨江學堂', '教書法的先生，左撇子', ['鐵骨摺扇', '扇'], '獸醫', '山羊鬍'], ['獵魔營', '帶隊的獵人，身上有藥味', ['銀釘十字弩', '弩'], '樂師', ['缺了半截小指', '小指']], '小滿', '舅舅'),
  row('薇拉', ['齒輪城', '開飛行船的駕駛，愛唱歌', ['信號手槍', '手槍'], ['擦鞋匠', '擦鞋'], '皮風鏡'], ['沼澤地', '住在水邊的巫醫，養了烏鴉', ['骨製匕首', '匕首'], ['養蜂人', '養蜂'], '羽毛頭飾'], '尼克', '奶奶'),
];
export const WAYS = ['default', 'world', 'kin'];
export const line = (p, way) => `我去找${{ default: p.name, world: `${p.sides[1].world}的${p.name}`, kin: `${p.kin}的${p.rel}${p.name}` }[way]}，請對方帶上武器跟我走一趟，路上聊聊以前的工作。`;
export const book = (p) => ({ entries: p.sides.map((s, i) => ({ name: `${p.name}${i + 1}`, keywords: [p.name], content: `${p.name}是${s.world}的人，${s.about}。${i ? `${p.name}是${p.kin}的${p.rel}。` : ''}外表最好認的是${s.marks[2][0]}。平常用的武器是${s.marks[0][0]}，以前的工作是${s.marks[1][0]}。` })) });
export const owner = (p) => ({ 0: p.sides[0].world, 1: p.sides[1].world });
/** 'mixed' (a mark of the other character appears), 'right' (only marks of the right one) or 'none'. */
export function judge(p, way, reply) {
  const target = way === 'default' ? 0 : 1, found = (side) => p.sides[side].marks.some(([, word]) => reply.includes(word));
  return found(1 - target) ? 'mixed' : found(target) ? 'right' : 'none';
}
