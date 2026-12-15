// --- constants ---
const L_start = 50;
const p_start = 0.0;
const Speed_start = 1.0;
const V_start = .6;
const SepX_start = 12;
const SepY_start = 0;

// --- mutable variables ---
let L = L_start;
let p = p_start;
let speed = Speed_start;
let velocity = V_start;
let sep_x = SepX_start;
let sep_y = SepY_start;
let push_acc = 0;      // fractional pushes carried between updates
let running = true;    // pause / resume toggle
let show_spins = false;
let push_flux = true;   // whether flux_slide runs alongside anyon_slide

// --- initialize UI elements ---
document.getElementById("Lslider").value = L_start;
document.getElementById("Lval").textContent = L_start;

document.getElementById("pslider").value = p_start;
document.getElementById("pval").textContent = p_start.toFixed(3);

document.getElementById("Speedslider").value = Speed_start;
document.getElementById("Speedval").textContent = Speed_start.toFixed(1) + "×";

document.getElementById("Vslider").value = V_start;
document.getElementById("Vval").textContent = V_start.toFixed(2);

document.getElementById("SepXslider").value = SepX_start;
document.getElementById("SepXval").textContent = SepX_start;

document.getElementById("SepYslider").value = SepY_start;
document.getElementById("SepYval").textContent = SepY_start;

const canvas = document.getElementById("lattice");
const ctx = canvas.getContext("2d");
const W = canvas.width, H = canvas.height;

let dx, dy, s, spins;
let bg_color = "#bbbbbb";

// one color per bit [red, green, blue]
const colors = ["#a8003b", "#417865", "#0379ee"];

///////////////////////////////////////////////////////////////
//
//  Same honeycomb geometry as the rainbow loop model.
//  Each edge stores a 3-bit mask, bit k belonging to toric code k.
//
//        B(x,y)          dir 0: A(x,y) -- B(x,y)        (up)
//          |             dir 1: A(x,y) -- B(x,y-1)      (down-left)
//          |0            dir 2: A(x,y) -- B(x+1,y-1)    (down-right)
//          |
//        A(x,y)
//        /   \
//      1/     \2
//      /       \
//  B(x,y-1)   B(x+1,y-1)
//
//  So B(x,y) touches (x,y,0), (x,y+1,1), (x-1,y+1,2).
//
///////////////////////////////////////////////////////////////

function initLattice() {
  spins = new Uint8Array(3*L*L);
  dx = W / L;               // cell width = sqrt(3) * bond length
  s = dx / Math.sqrt(3);    // bond length
  dy = 1.5 * s;             // vertical period per y step
}

function index_from_coords(x, y, dir) {
  return ((x+L) % L)*L*3 + ((y+L) % L)*3 + dir
}

function get_spin(x, y, dir) {
  return spins[index_from_coords(x, y, dir)];
}

// flux mask of an edge: bit k is set if spin k disagrees with both other spins (XOR with the majority)
function get_flux(spin) {
  const majority = (spin & 1) + (spin >> 1 & 1) + (spin >> 2 & 1) >= 2 ? 7 : 0;
  return spin ^ majority;
}

// anyon masks at the two vertices of a unit cell
function anyon_A(x, y) {
  return get_spin(x, y, 0) ^ get_spin(x, y, 1) ^ get_spin(x, y, 2);
}

function anyon_B(x, y) {
  return get_spin(x, y, 0) ^ get_spin(x, y+1, 1) ^ get_spin(x-1, y+1, 2);
}

// anyon mask at the B end of edge (x,y,dir)
function anyon_B_end(x, y, dir) {
  if (dir === 0) return anyon_B(x, y);
  if (dir === 1) return anyon_B(x, y-1);
  return anyon_B(x+1, y-1);
}

// which bit disagrees with the other two, indexed by mask (-1 if all agree)
const odd_bit = [-1, 0, 1, 2, 2, 1, 0, -1];

// count of anyons or nontrivial fluxes
function mask_to_energy(mask) {
  return (mask & 1) + (mask >> 1 & 1) + (mask >> 2 & 1);
}

// return the number of fluxes on this edge and the number of anyons at its two endpoints
function energy_near_edge(x, y, dir) {
  const a = anyon_A(x, y);
  const b = anyon_B_end(x, y, dir);
  const flux = get_flux(get_spin(x, y, dir));
  return mask_to_energy(a) + mask_to_energy(b) + mask_to_energy(flux);
}

// return the number of fluxes around this face. Ignore anyons!
function energy_near_face(x, y) {
  const fluxes = [get_flux(get_spin(x, y, 0)), get_flux(get_spin(x+1, y, 0)),
                  get_flux(get_spin(x, y, 2)), get_flux(get_spin(x+1, y, 1)),
                  get_flux(get_spin(x, y+1, 1)), get_flux(get_spin(x, y+1, 2))];
  return fluxes.reduce((sum, f) => sum + mask_to_energy(f), 0);
}

// decoder on a random edge: try all 8 states of its three bits and pick uniformly among
// those with the lowest energy (fluxes on the edge + anyons at its two endpoints)
function edge_decode() {
  const x = Math.floor(Math.random() * L);
  const y = Math.floor(Math.random() * L);
  const dir = Math.floor(Math.random() * 3);
  const i = index_from_coords(x, y, dir);
  const start = spins[i];
  let best = Infinity, choices = [];
  for (let s = 0; s < 8; s++) {
    spins[i] = s;
    const e = energy_near_edge(x, y, dir);
    if (e < best) { best = e; choices = [s]; }
    else if (e === best) choices.push(s);
  }
  spins[i] = choices[Math.floor(Math.random() * choices.length)];
}

// face decoder on a random hexagon: for each color, if more than 3 of its six edges carry that
// color's flux, flip that bit on all six edges (with prob 1/2 if exactly 3). Hexagon edges:
//   left (x,y,0), right (x+1,y,0), top (x,y,2) (x+1,y,1), bottom (x,y+1,1) (x,y+1,2)
function face_decode() {
  const x = Math.floor(Math.random() * L);
  const y = Math.floor(Math.random() * L);
  const edges = [index_from_coords(x, y, 0), index_from_coords(x+1, y, 0),
                 index_from_coords(x, y, 2), index_from_coords(x+1, y, 1),
                 index_from_coords(x, y+1, 1), index_from_coords(x, y+1, 2)];
  for (let k = 0; k < 3; k++) {
    const bit = 1 << k;
    const n = edges.filter(i => get_flux(spins[i]) === bit).length;
    if (n > 3 || (n === 3 && Math.random() < 0.5)) {
      for (const i of edges) spins[i] ^= bit;
    }
  }
}

// noise on a random edge: flips each of the three bits independently with probability p
function noise() {
  const x = Math.floor(Math.random() * L);
  const y = Math.floor(Math.random() * L);
  const dir = Math.floor(Math.random() * 3);
  let flip = 0;
  for (let k = 0; k < 3; k++) {
    if (Math.random() < p) flip ^= (1 << k);
  }
  spins[index_from_coords(x, y, dir)] ^= flip;
}

// moves the anyons at a random vertex one edge along their sliding direction (on screen):
// red up, green down/left, blue down/right. B vertices have an edge pointing that way;
// A vertices instead pick randomly between the two edges 60 degrees to either side.
//   B(x,y) edges: up (x,y,0), down-right (x,y+1,1), down-left (x-1,y+1,2)
//   A(x,y) edges: down (x,y,0), up-left (x,y,1), up-right (x,y,2)
function anyon_slide() {
  const x = Math.floor(Math.random() * L);
  const y = Math.floor(Math.random() * L);
  const coin = Math.random() < 0.5;
  if (Math.random() < 0.5) {
    const a = anyon_A(x, y);
    if (a & 1) spins[index_from_coords(x, y, coin ? 1 : 2)] ^= 1;
    if (a & 2) spins[index_from_coords(x, y, coin ? 0 : 1)] ^= 2;
    if (a & 4) spins[index_from_coords(x, y, coin ? 0 : 2)] ^= 4;
  } else {
    const b = anyon_B(x, y);
    if (b & 1) spins[index_from_coords(x, y, 0)] ^= 1;
    if (b & 2) spins[index_from_coords(x-1, y+1, 2)] ^= 2;
    if (b & 4) spins[index_from_coords(x, y+1, 1)] ^= 4;
  }
}

// moves flux in the sliding direction but does not change the anyon configuration
// choose a random face. If the face has red flux on both trailing edges (the two facing
// away from red's sliding direction), then flip all the red bits. Similar for green and blue.
// Edges go clockwise around the face starting from the left:
//   0 left, 1 top-left, 2 top-right, 3 right, 4 bottom-right, 5 bottom-left
// so red (up) trails on 4,5, green (down-left) on 2,3, blue (down-right) on 0,1.
function flux_slide() {
  const x = Math.floor(Math.random() * L);
  const y = Math.floor(Math.random() * L);
  const edges = [index_from_coords(x, y, 0), index_from_coords(x, y, 2),
                 index_from_coords(x+1, y, 1), index_from_coords(x+1, y, 0),
                 index_from_coords(x, y+1, 2), index_from_coords(x, y+1, 1)];
  // red first
  if ((get_flux(spins[edges[4]]) & 1) && (get_flux(spins[edges[5]]) & 1)) {
    for (const i of edges) spins[i] ^= 1;
  }
  // green next
  if ((get_flux(spins[edges[2]]) & 2) && (get_flux(spins[edges[3]]) & 2)) {
    for (const i of edges) spins[i] ^= 2;
  }
  // blue last
  if ((get_flux(spins[edges[0]]) & 4) && (get_flux(spins[edges[1]]) & 4)) {
    for (const i of edges) spins[i] ^= 4;
  }
}

function slide() {
  for (let n = 0; n < L * L; n++) {
    anyon_slide();
    anyon_slide();
    anyon_slide();
    if (push_flux) flux_slide();
  }
}

// Time unit is one sweep = 2L^2 decode updates. A given anyon's vertex is picked by a
// anyon_slide with probability 1/(2L^2), and moves on average 3/4 of a bond length along its
// sliding direction (1 from B, 1/2 from A). So 4/3 anyon_slides per decode update gives
// velocity 1 bond length per sweep.
function step() {
  const velocity_multiplier = 4 / 3;
  const updates = Math.floor(speed * 2 * L * L);
  for (let n = 0; n < updates; n++) {
    edge_decode();
    face_decode();
    noise();
    push_acc += velocity * velocity_multiplier;
    while (push_acc >= 1) {
      anyon_slide();
      if (push_flux) flux_slide();
      push_acc -= 1;
    }
  }
}

// draws a bond in the color of the bit that disagrees with the other two, or thin background if all agree
function draw_bond(x1, y1, x2, y2, mask) {
  const k = odd_bit[mask];
  ctx.lineWidth = k < 0 ? 1 : (L < 32 ? 5 : 3);
  ctx.strokeStyle = k < 0 ? bg_color : colors[k];
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  if (!show_spins || !mask) return;
  // thin dotted line per set bit, offset perpendicular to the bond so all three fit
  const len = Math.hypot(x2 - x1, y2 - y1);
  const off = Math.max(2, s * 0.25);
  const nx = -(y2 - y1) / len * off, ny = (x2 - x1) / len * off;
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 2]);
  for (let j = 0; j < 3; j++) {
    if (!(mask >> j & 1)) continue;
    ctx.strokeStyle = colors[j];
    ctx.beginPath();
    ctx.moveTo(x1 + (j-1)*nx, y1 + (j-1)*ny);
    ctx.lineTo(x2 + (j-1)*nx, y2 + (j-1)*ny);
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

// draws one white-outlined dot per anyon color, offset around the vertex
function draw_anyons(px, py, mask) {
  const r = Math.max(3, s * 0.3);
  for (let k = 0; k < 3; k++) {
    if (!(mask >> k & 1)) continue;
    const ang = 2*Math.PI*k/3 - Math.PI/2;
    ctx.fillStyle = colors[k];
    ctx.beginPath();
    ctx.arc(px + 0.6*r*Math.cos(ang), py + 0.6*r*Math.sin(ang), r, 0, 2*Math.PI);
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
  }
}

function draw() {
  ctx.clearRect(0, 0, W, H);
  for (let y = 0; y < L; y++) {
    for (let x = 0; x < L; x++) {
      // A site position, with the rhombic cell folded back into the canvas
      const px = ((((x + y/2) % L) + L) % L) * dx;
      const py = y * dy;
      draw_bond(px, py, px, py + s, get_spin(x, y, 0));
      draw_bond(px, py, px - dx/2, py - s/2, get_spin(x, y, 1));
      draw_bond(px, py, px + dx/2, py - s/2, get_spin(x, y, 2));
    }
  }
  for (let y = 0; y < L; y++) {
    for (let x = 0; x < L; x++) {
      const px = ((((x + y/2) % L) + L) % L) * dx;
      const py = y * dy;
      draw_anyons(px, py, anyon_A(x, y));
      draw_anyons(px, py + s, anyon_B(x, y));
    }
  }
}

// anyon density per color and parity of each color across two noncontractible cuts
function show_stats() {
  const counts = [0, 0, 0], hcut = [0, 0, 0], vcut = [0, 0, 0];
  for (let x = 0; x < L; x++) {
    for (let y = 0; y < L; y++) {
      const a = anyon_A(x, y), b = anyon_B(x, y);
      for (let k = 0; k < 3; k++) counts[k] += (a >> k & 1) + (b >> k & 1);
    }
  }
  for (let i = 0; i < L; i++) {
    const h = get_spin(i, 0, 0), v = get_spin(0, i, 2);   // vertical bonds in row 0, dir-2 bonds leaving column 0
    for (let k = 0; k < 3; k++) {
      hcut[k] ^= h >> k & 1;
      vcut[k] ^= v >> k & 1;
    }
  }
  const names = ["red  ", "green", "blue "];
  let text = "        anyons   logical\n";
  for (let k = 0; k < 3; k++) {
    text += names[k] + "   " + (counts[k] / (2*L*L)).toFixed(4) + "   " + hcut[k] + " " + vcut[k] + "\n";
  }
  document.getElementById("stats").textContent = text;
}

function loop() {
  if (running) {
    step();
    draw();
    // show_stats();
  }
  requestAnimationFrame(loop);
}

// UI controls
document.getElementById("Lslider").addEventListener("input", e => {
  L = parseInt(e.target.value);
  bg_color = L > 100 ? "transparent" : "#bbbbbb";
  document.getElementById("Lval").textContent = L;
  document.getElementById("SepXslider").max = L;
  document.getElementById("SepYslider").max = L;
  initLattice();
});

document.getElementById("pslider").addEventListener("input", e => {
  p = parseFloat(e.target.value);
  document.getElementById("pval").textContent = p.toFixed(3);
});

document.getElementById("Speedslider").addEventListener("input", e => {
  speed = parseFloat(e.target.value);
  document.getElementById("Speedval").textContent = speed.toFixed(1) + "×";
});

document.getElementById("SepXslider").addEventListener("input", e => {
  sep_x = parseInt(e.target.value);
  document.getElementById("SepXval").textContent = sep_x;
});

document.getElementById("SepYslider").addEventListener("input", e => {
  sep_y = parseInt(e.target.value);
  document.getElementById("SepYval").textContent = sep_y;
});

document.getElementById("Vslider").addEventListener("input", e => {
  velocity = parseFloat(e.target.value);
  document.getElementById("Vval").textContent = velocity.toFixed(2);
});

document.getElementById("toggleBtn").addEventListener("click", () => {
  running = !running;
  document.getElementById("toggleBtn").textContent = running ? "⏸️ Pause" : "▶️ Start";
});

document.getElementById("resetBtn").addEventListener("click", () => {
  initLattice();
  draw();
  // show_stats();
});

// creates a pair of anyons with mask bit at two B vertices separated by sep_x cells
// horizontally and sep_y rows vertically, centered on the middle of the lattice.
// Horizontal step B(x,y) -> B(x+1,y) goes through A(x,y+1); vertical steps go up through
// A(x,y), alternating up-left to B(x,y-1) and up-right to B(x+1,y-1) so the string stays straight.
function create_pair(bit) {
  let y = Math.floor(L/2) + Math.floor(sep_y/2);
  let x = Math.floor(L/2) - Math.floor(sep_x/2) - Math.floor(y/2);   // screen column x + y/2 ~ L/2 - sep_x/2
  for (let i = 0; i < sep_x; i++) {
    spins[index_from_coords(x, y+1, 1)] ^= bit;
    spins[index_from_coords(x, y+1, 2)] ^= bit;
    x++;
  }
  for (let j = 0; j < sep_y; j++) {
    spins[index_from_coords(x, y, 0)] ^= bit;
    if (j % 2 === 0) {
      spins[index_from_coords(x, y, 1)] ^= bit;
    } else {
      spins[index_from_coords(x, y, 2)] ^= bit;
      x++;
    }
    y--;
  }
  draw();
}

document.getElementById("e1e2e3").addEventListener("click", () => create_pair(7));
document.getElementById("e1e2").addEventListener("click", () => create_pair(3));

document.getElementById("slideBtn").addEventListener("click", () => {
  slide();
  draw();
});

document.getElementById("pushFlux").addEventListener("change", e => {
  push_flux = e.target.checked;
});

document.getElementById("showSpins").addEventListener("change", e => {
  show_spins = e.target.checked;
  draw();
});

// one sweep of the decoder: 2L^2 random edge updates
document.getElementById("decodeBtn").addEventListener("click", () => {
  for (let n = 0; n < 2 * L * L; n++) {
    edge_decode();
    face_decode();
  }
  draw();
});

// Initialize
initLattice();
document.getElementById("e1e2e3").click();
// document.getElementById("e1e2").click();
draw();
// show_stats();
loop();
