// What food and drinks look like. Each one is a dish with a few simple shapes on it, in centimetres.
// For anything that is not in this list, the agents describe one themselves with the same parts.
export const DISHES = ['plate', 'bowl', 'board', 'box', 'glass', 'mug', 'hand'];
export const SHAPES = ['ball', 'dome', 'box', 'disc', 'cone', 'ring', 'stick'];

/** size: width, height, depth. at: to the right, up from the dish, towards you. tilt: degrees, leaning to the side. */
const p = (shape, color, [w, h, d = w], [x = 0, y = 0, z = 0] = [], tilt = 0) => ({ shape, color, w, h, d, x, y, z, tilt });
const around = (n, r, make) => Array.from({ length: n }, (_, i) => make(Math.cos((i / n) * 6.283) * r, Math.sin((i / n) * 6.283) * r, i)).flat();
const pile = (n, make) => Array.from({ length: n }, (_, i) => make(((i * 37) % 11) - 5, ((i * 53) % 9) - 4, i)); // looks thrown together, and is the same every time

const BUN = '#d1893f';
const TOAST = '#dba45c';
const GREEN = '#5f9e3c';
const RED = '#c93a2b';
const CHEESE = '#f5bd3b';
const BROWN = '#6b3d22';
const CREAM = '#f7ecd4';

/** [name, other words for it, dish, colour of what fills the dish, parts] The first that fits counts, so the more exact ones come first. */
export const FOODS = [
  ['burger', /burgers?|cheeseburgers?|hamburgers?|vada pav/, 'plate', '', [p('disc', BUN, [12, 2.4]), p('disc', GREEN, [13.4, 0.9], [0, 2.3]), p('disc', BROWN, [12.4, 2.4], [0, 3.1]), p('box', CHEESE, [11.6, 0.5], [0, 5.4]), p('disc', RED, [11, 1], [0, 5.8]), p('dome', BUN, [12.6, 5.4], [0, 6.7]), ...around(7, 3.4, (x, z) => p('ball', CREAM, [0.9, 0.6], [x, 11, z]))]],
  ['pizza', /pizzas?/, 'board', '', [p('disc', BUN, [24, 1.8]), p('disc', RED, [21.5, 0.5], [0, 1.6]), p('disc', CHEESE, [20.5, 0.6], [0, 1.9]), ...around(7, 7, (x, z) => p('disc', '#b02a20', [4, 0.5], [x, 2.4, z])), p('disc', '#b02a20', [4, 0.5], [0, 2.4]), ...around(5, 4.2, (x, z) => p('ball', GREEN, [1.8, 0.8], [x, 2.4, z]))]],
  ['hot dog', /hot ?dogs?|sausages?/, 'plate', '', [p('stick', BUN, [18, 5], [0, 0, -2]), p('stick', BUN, [18, 5], [0, 0, 2]), p('stick', '#b4472e', [20, 3.6], [0, 3]), p('stick', '#f2c12e', [16, 0.9], [0, 6.3])]],
  ['fries', /(french |masala )?fries|potato wedges/, 'box', '#d1342b', pile(16, (x, z, i) => p('box', '#f2c452', [1.3, 9, 1.3], [x * 0.75, -2 + (i % 4), z * 0.4], ((i * 29) % 20) - 10))],
  ['popcorn', /pop ?corn/, 'box', '#d1342b', pile(20, (x, z, i) => p('ball', i % 3 ? '#fdf3d3' : '#f6dd8b', [2.9, 2.6], [x * 0.85, -0.5 + (i % 3) * 1.3, z * 0.5]))],
  ['taco', /tacos?|nachos?|quesadillas?/, 'plate', '', [-5, 0, 5].flatMap((z) => [p('dome', '#e5ac3f', [13, 7, 2.6], [0, 0, z]), p('dome', GREEN, [12, 7.8, 1.3], [0, 0, z]), p('ball', RED, [2.4, 2], [1.5, 6.6, z])])],
  ['wrap', /wraps?|burritos?|(kathi |spring |egg |chicken |paneer )?rolls?|frankies?|shawarma|kebabs?/, 'plate', '', [p('stick', '#ecd0a0', [18, 6], [0, 0, -3.4]), p('stick', '#ecd0a0', [18, 6], [0, 0, 3.4]), ...[-3.4, 3.4].flatMap((z) => [p('ball', GREEN, [2, 4.4], [8.4, 0.8, z]), p('ball', RED, [1.6, 2.4], [9, 1.8, z])])]],
  ['sandwich', /sandwich(es)?|sandwhich|subs?|paninis?|toasties?/, 'plate', '', [-4.2, 4.2].flatMap((z) => [p('box', TOAST, [14, 1.8, 7], [0, 0, z]), p('box', GREEN, [14.6, 0.7, 7.5], [0, 1.8, z]), p('box', RED, [13.4, 0.9, 6.8], [0, 2.5, z]), p('box', CHEESE, [14.2, 0.6, 7.2], [0, 3.4, z]), p('box', TOAST, [14, 1.8, 7], [0, 4, z])])],
  ['samosa', /samosas?|pakoras?|kachoris?|puffs?/, 'plate', '', [[-5, 1], [5, 2], [0, -5]].map(([x, z]) => p('cone', '#c98a35', [8.5, 7.5, 7.5], [x, 0, z])).concat(p('disc', '#3f7d3a', [5, 1], [0, 0, 7]))],
  ['dosa', /(masala )?dosas?|crepes?|uttapam/, 'plate', '', [p('stick', '#d79a45', [25, 5.5], [0, 0, -2]), p('disc', '#f4f1e6', [6, 1.6], [-5, 0, 6.5]), p('disc', '#c8592b', [6, 1.6], [4, 0, 6.5])]],
  ['idli', /idlis?|vadas?/, 'plate', '', [...around(4, 5, (x, z) => p('dome', '#fbf8ee', [7.5, 3], [x, 0, z])), p('disc', '#c8592b', [5, 1.4], [0, 0, 0])]],
  ['dumplings', /momos?|dumplings?|dim ?sums?|ravioli|gyoza/, 'plate', '', [...around(6, 6.4, (x, z) => [p('dome', '#f3ead4', [5.6, 3.6], [x, 0, z]), p('cone', '#f3ead4', [2.4, 1.6], [x, 3.1, z])]), p('disc', RED, [5, 1.4])]],
  ['sushi', /sushis?|maki/, 'board', '', [-8, -2.7, 2.7, 8].flatMap((x, i) => [p('disc', '#1f2b25', [4.6, 3.4], [x, 0, -3]), p('disc', '#fdfdf8', [4, 0.4], [x, 3.3, -3]), p('ball', ['#f0794e', GREEN][i % 2], [1.6, 0.8], [x, 3.5, -3]), p('box', '#fdfdf8', [3.4, 2.4, 6], [x, 0, 4]), p('box', '#f0794e', [3.8, 1, 6.6], [x, 2.3, 4])])],
  ['noodles', /noodles?|ramen|maggi|spaghetti|pastas?|chow ?mein|macaroni/, 'bowl', '#e0a94f', [...around(7, 3.6, (x, z, i) => p('ring', i % 2 ? '#f2cf7c' : '#e9bd62', [6.4, 1.1], [x, (i % 3) * 0.5, z])), p('ring', '#f2cf7c', [5, 1.2], [0, 1.4]), p('ball', RED, [2.4, 1.6], [2.6, 1.8, 2]), p('ball', GREEN, [2, 1.2], [-3, 1.6, 1]), p('ball', GREEN, [1.8, 1.2], [0.4, 2, -3])]],
  ['salad', /salads?|veggies|vegetables?/, 'bowl', '#7eb04b', [...pile(12, (x, z, i) => p('ball', i % 2 ? '#8cc152' : GREEN, [4.6, 1.8, 3.4], [x, (i % 3) * 0.8, z], ((i * 31) % 60) - 30)), ...around(4, 3.6, (x, z) => p('ball', RED, [2.6, 2.4], [x, 2, z]))]],
  ['curry', /curr(y|ies)|dal|daal|paneer|butter chicken|tikka masala|sambar|rajma|chole|sabzi|korma/, 'bowl', '#c9641f', [...pile(7, (x, z) => p('box', '#f3dfb4', [2.8, 2, 2.8], [x * 0.85, -0.6, z * 0.85])), ...around(4, 2.4, (x, z) => p('ball', GREEN, [1.3, 0.5], [x, 1.5, z]))]],
  ['soup', /soups?|broth|stews?/, 'bowl', '#d8672c', [p('ring', CREAM, [5, 0.4], [0, 0]), ...around(3, 2.2, (x, z) => p('ball', GREEN, [1.3, 0.5], [x, 0.1, z]))]],
  ['rice', /(fried )?rice|biryanis?|biriyanis?|pulao|risotto|paella|thalis?|poha|khichdi/, 'plate', '', [p('dome', '#f0cf73', [19, 6.5]), ...pile(10, (x, z, i) => p('ball', ['#b4612b', GREEN, '#fbf3dc'][i % 3], [2.4, 1.6], [x, 4.6, z * 0.8]))]],
  ['bread', /rotis?|chapatis?|naans?|parathas?|puris?|bhaturas?|tortillas?/, 'plate', '', [0, 1, 2].flatMap((i) => [p('disc', '#e6c48c', [18 - i, 1], [i * 0.6, i, 0]), p('ball', '#a86f33', [3, 0.3], [i * 2 - 3, i + 0.9, 3 - i * 2])])],
  ['ice cream', /ice ?creams?|gelato|sundaes?|kulfi/, 'hand', '', [p('cone', '#d79a4c', [6, -11], [0, 0]), p('ball', '#f7c4cf', [7.4, 6.6], [0, 9]), p('ball', CREAM, [6.6, 6], [0, 13.6]), p('ball', BROWN, [5.6, 5], [0, 17.8]), p('ball', RED, [2, 2], [0, 22.2])]],
  ['cupcake', /cup ?cakes?|muffins?/, 'plate', '', [p('disc', '#b5683a', [7.4, 5]), p('dome', '#f5a9bd', [9, 4.4], [0, 4.8]), p('dome', '#f5a9bd', [5.6, 3.4], [0, 8]), p('ball', RED, [2, 2], [0, 11])]],
  ['cake', /(birthday )?cakes?|pastr(y|ies)|brownies?|pies?|cheese ?cakes?|tiramisu/, 'plate', '', [p('disc', '#8a4b2a', [15, 4]), p('disc', CREAM, [15.3, 1], [0, 4]), p('disc', '#8a4b2a', [15, 4], [0, 5]), p('disc', '#f7c4cf', [15.8, 1.6], [0, 9]), ...around(7, 5.8, (x, z) => p('ball', RED, [2.2, 2.2], [x, 10.4, z])), p('stick', '#f2c12e', [1, 1], [0, 10.4]), p('box', '#4f8fd6', [0.9, 5, 0.9], [0, 10.4]), p('ball', '#ffb238', [1.2, 2], [0, 15.4])]],
  ['donut', /do(ugh)?nuts?|bagels?/, 'plate', '', [p('ring', '#c98a45', [13, 4.4]), p('ring', '#f06f9b', [12.4, 3.6], [0, 1.4]), ...around(9, 4.6, (x, z, i) => p('ball', ['#ffffff', '#f2c12e', '#4f8fd6'][i % 3], [1.3, 0.8], [x, 4.7, z]))]],
  ['pancakes', /pancakes?|waffles?/, 'plate', '', [0, 1, 2, 3].map((i) => p('disc', i % 2 ? '#e0a556' : '#cf8f42', [14.5, 1.8], [(i % 2) * 0.6, i * 1.8])).concat(p('box', '#fbe58f', [3.4, 1.6], [0, 7.2]), p('disc', '#9a4f1c', [9, 0.3], [0, 7]))],
  ['cookies', /cookies?|biscuits?|crackers?/, 'plate', '', [[-4, 0, 1], [4, 0, 2], [0, 1.4, -2], [1, 2.8, 2]].flatMap(([x, y, z]) => [p('disc', '#cf964f', [8.6, 1.5], [x, y, z]), ...around(4, 2.3, (a, b) => p('ball', BROWN, [1.3, 0.8], [x + a, y + 1.2, z + b]))])],
  ['croissant', /croissants?/, 'plate', '', [-6, -3.4, 0, 3.4, 6].map((x) => p('ball', Math.abs(x) % 6 ? '#d08c3c' : '#c47e31', [5.4, 7 - Math.abs(x) * 0.5, 8 - Math.abs(x) * 0.6], [x, 0, Math.abs(x) * 0.5]))],
  ['sweets', /gulab ?jamuns?|lad+[uo]+s?|rasgullas?|jalebis?|barfis?|sweets?|mithai|cand(y|ies)|toffees?/, 'plate', '', [...around(6, 5.6, (x, z, i) => p('ball', i % 2 ? '#8a3f1c' : '#eaa12f', [5, 4.6], [x, 0, z])), p('ball', '#eaa12f', [5, 4.6]), p('ball', '#8a3f1c', [5, 4.6], [0, 4])]],
  ['hot chocolate', /hot choc(olate)?|cocoa/, 'mug', BROWN, [p('ball', '#ffffff', [2.6, 1.8], [-1.4, 0, 0.6]), p('ball', '#ffffff', [2.4, 1.8], [1.4, 0, -0.6])]],
  ['milkshake', /(milk ?)?shakes?|smoothies?|lassi|frapp\w*|thick ?shake/, 'glass', '#f3b7c5', [p('ball', '#ffffff', [6.6, 4], [0, 0]), p('ball', RED, [2, 2], [0, 3.6]), p('box', '#4f8fd6', [0.9, 10, 0.9], [2, -2, 0], -12)]],
  ['juice', /juices?|lemonades?|nimbu pani|mojitos?|sherbet/, 'glass', '#f59b23', [p('disc', '#f7c04a', [5, 0.9], [3.4, -0.6, 0], 75), p('box', '#e5493d', [0.9, 10, 0.9], [-1.6, -4, 0], 10)]],
  ['cola', /colas?|cokes?|pepsi|sodas?|sprite|thums? ?up|soft drinks?|cold drinks?|root beer/, 'glass', '#3a1b10', [p('box', '#dfeef5', [2.4, 2.4], [-1.3, -1.2, 0.8], 15), p('box', '#dfeef5', [2.2, 2.2], [1.4, -1, -0.7], -20), p('box', '#e5493d', [0.9, 10, 0.9], [1.8, -4, 0], -10)]],
  ['beer', /beers?|wines?|whisk(e)?y|champagne|cocktails?/, 'glass', '#e2a32c', [p('disc', '#fffaf0', [7, 1.6])]],
  ['milk', /milk|buttermilk|chaas/, 'glass', '#fbfaf5', []],
  ['iced coffee', /(iced|cold) (coff?ee?|tea|latte)|cold brew/, 'glass', '#9a643a', [p('box', '#dfeef5', [2.4, 2.4], [-1.3, -1.2, 0.8], 15), p('box', '#dfeef5', [2.2, 2.2], [1.4, -1, -0.7], -20)]],
  ['cappuccino', /cappuc+ino|lat+es?|flat white|mocha|macchiato/, 'mug', '#c99763', [p('ball', CREAM, [3.4, 0.5, 2.6], [0, -0.1])]],
  ['coffee', /coff?ee?|espresso|americano/, 'mug', '#4a2c18', []],
  ['tea', /teas?|chai/, 'mug', '#b8743a', []],
  ['watermelon', /(water)?melons?/, 'plate', '', [-4, 1, 6].flatMap((x) => [p('dome', '#3b8a45', [15, 8, 2.6], [0, 0, x - 1]), p('dome', '#e8485a', [13.4, 7.2, 2.9], [0, 0.2, x - 1])])],
  ['water', /water/, 'glass', '#bfe3f0', []],
  ['apple', /apples?|pomegranates?|peach(es)?/, 'hand', '', [p('ball', RED, [8, 7.4]), p('box', BROWN, [0.6, 2.4, 0.6], [0, 6.8], 12), p('ball', GREEN, [2.8, 0.6, 1.5], [1.6, 8.2])]],
  ['banana', /bananas?/, 'plate', '', [-2.4, 0.4, 3.2].flatMap((z) => [p('stick', '#f4cf3f', [8, 3.4], [-3.4, 0.9, z], -18), p('stick', '#f4cf3f', [8, 3.4], [3.4, 0.9, z], 18), p('ball', BROWN, [1.2, 1.2], [7.6, 3.6, z])])],
  ['oranges', /oranges?|mangoe?s?|lemons?|limes?/, 'bowl', '#f0922b', [...around(4, 3.5, (x, z) => p('ball', '#f5942a', [6, 6], [x, -1.5, z])), p('ball', '#f5942a', [6, 6], [0, 3])]],
  ['fruit', /fruits?|grapes?|berr(y|ies)|strawberr(y|ies)/, 'bowl', '#7a4f8f', [p('ball', RED, [6, 5.6], [-3, -1, 1]), p('ball', '#f5942a', [5.6, 5.6], [3, -1, 2]), p('stick', '#f4cf3f', [11, 3], [0, 1.6, -3], 8), ...pile(8, (x, z, i) => p('ball', '#6d3f8c', [2, 2], [x * 0.4, 2.4 + (i % 2), z * 0.3 + 2.6]))]],
  ['omelette', /omelet(te)?s?|(fried |boiled )?eggs?/, 'plate', '', [p('ball', '#fdfcf6', [12, 1, 10], [-2.5, 0, -1]), p('dome', '#f6b02c', [4.6, 2], [-2.5, 0.7, -1]), p('ball', '#fdfcf6', [10, 1, 10], [4.5, 0, 3]), p('dome', '#f6b02c', [4.4, 2], [4.5, 0.7, 3])]],
  ['toast', /toasts?|breads?|buns?|butter/, 'plate', '', [p('box', TOAST, [12, 2, 12], [-1, 0]), p('box', '#f0cd92', [10.4, 0.4, 10.4], [-1, 1.8]), p('box', TOAST, [12, 2, 12], [1.5, 2, 1]), p('box', '#f0cd92', [10.4, 0.4, 10.4], [1.5, 3.8, 1]), p('box', '#fbe58f', [3.4, 1.3], [1.5, 4.1, 1])]],
  ['fish', /fish|salmon|tuna|prawns?|shrimps?|seafood/, 'plate', '', [p('ball', '#e58a5f', [17, 4, 7]), p('cone', '#e58a5f', [6, 3, 7], [9.5, 0]), p('disc', '#f7df57', [4, 0.8], [-3, 3.4, 1]), ...around(3, 7, (x, z) => p('ball', GREEN, [3, 1.6], [x, 0, z]))]],
  ['chicken', /chicken|tandoori|wings?|drumsticks?|turkey|meat|mutton|steaks?|bbq|barbecue/, 'plate', '', [[-4, -2], [4, 1.5], [-2, 5]].flatMap(([x, z]) => [p('ball', '#b9642a', [9, 6, 6.4], [x, 0, z]), p('stick', '#f6eedd', [6, 1.6], [x + 6, 2, z]), p('ball', '#f6eedd', [2.3, 2.3], [x + 8.6, 1.7, z])])],
  ['crisps', /crisps?|chips|namkeen|snacks?|peanuts?|nuts/, 'bowl', '#e9b13c', pile(16, (x, z, i) => p('ball', i % 2 ? '#f2c452' : '#e6ac3a', [5, 0.8, 3.8], [x * 0.9, (i % 4) * 0.9, z], ((i * 41) % 70) - 35))],
  ['chocolate', /choc(olate)?s?/, 'plate', '', [-5.1, -1.7, 1.7, 5.1].flatMap((x) => [-3.4, 0, 3.4].map((z) => p('box', BROWN, [3.2, 2, 3.2], [x, 0, z])))],
  ['cheese', /cheese/, 'board', '', [p('box', CHEESE, [13, 6, 9]), ...[[-3, 1], [2, 3], [4, 0]].map(([x, y]) => p('ball', '#dd9d1f', [2.4, 2.4, 0.8], [x, y + 1, 4.4]))]],
  ['lunch', /lunch|dinner|breakfast|meals?|food|something to eat/, 'plate', '', [p('dome', '#fbf6e6', [9, 4.4], [-5, 0, -2]), p('ball', '#b9642a', [9, 4.6, 6], [5, 0, -2]), ...pile(6, (x, z, i) => p('ball', i % 2 ? GREEN : '#f0922b', [2.6, 2], [x * 0.8, 0, 6 + z * 0.3]))]],
].map(([name, words, on, fill, parts]) => ({ name, words: new RegExp(`(^|[^a-z])(${words.source})(?![a-z])`, 'i'), on, fill, parts }));
/** Under a silver lid, for what nobody described. */
const COVERED = { on: 'plate', fill: '', parts: [p('dome', '#cfd4d8', [20, 11]), p('ball', '#b9bfc4', [2.6, 2.6], [0, 10.6])] };

const COLOR = /^#[0-9a-f]{6}$/i;
const within = (x, low, high, or) => (Number.isFinite(x) ? Math.min(high, Math.max(low, x)) : or);
/** Keeps what can be drawn of a look somebody made up. Null when nothing is left. */
function tidyLook(look) {
  if (!DISHES.includes(look?.on)) return null;
  const fill = COLOR.test(look.fill) ? look.fill : '';
  const parts = (Array.isArray(look.parts) ? look.parts : []).filter((x) => SHAPES.includes(x?.shape) && COLOR.test(x.color)).slice(0, 40).map((x) => {
    const w = within(x.w, 0.3, 28, 4);
    return { shape: x.shape, color: x.color, w, h: within(x.h, 0.3, 24, w), d: within(x.d, 0.3, 28, w), x: within(x.x, -14, 14, 0), y: within(x.y, -6, 24, 0), z: within(x.z, -14, 14, 0), tilt: within(x.tilt, -90, 90, 0) };
  });
  return parts.length || (fill && ['glass', 'mug', 'bowl'].includes(look.on)) ? { on: look.on, fill, parts } : null;
}
/** What a thing looks like: as it is known here, as somebody described it, or under a lid. */
export function foodNamed(name, look) {
  const { on, fill, parts } = FOODS.find((f) => f.words.test(name)) ?? tidyLook(look) ?? COVERED;
  return { name, on, fill, parts };
}
export const isDrink = (food) => ['glass', 'mug'].includes(food.on);
/** What people have for lunch when nobody asks. */
export const MEALS = ['burger', 'pizza', 'sandwich', 'noodles', 'salad', 'curry', 'rice', 'wrap', 'dosa', 'sushi', 'soup', 'taco'];
