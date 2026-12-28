// Sliding toric codes, with the dynamics of the report / decode_torus.c:
// anyon slide (+ backward-vertex nucleation), two-low flux slide, edge cool, face cool,
// and optional continuous noise, all randomly interleaved.

// --- constants ---
const L_start = 50;
const p_start = 0.0;
const Speed_start = 1.0;
const Va_start = 1.5;
const Vf_start = 1.0;
const SepX_start = 12;
const SepY_start = 0;

// --- mutable variables ---
let L = L_start;
let p = p_start;          // noise: X_e^i applied at rate p per edge per colour per time step
let speed = Speed_start;  // time steps per frame
let va = Va_start;        // v_a^0: anyon slides per vertex per time step
let vf = Vf_start;        // v_f^0: flux slides per face per colour per time step
let sep_x = SepX_start;
let sep_y = SepY_start;
let t_acc = 0;            // fractional events carried between frames
let running = true;       // pause / resume toggle
let show_spins = false;
let nucleate = true;      // backward-vertex rule

// --- initialize UI elements ---
document.getElementById("Lslider").value = L_start;
document.getElementById("Lval").textContent = L_start;

document.getElementById("pslider").value = p_start;
document.getElementById("pval").textContent = p_start.toFixed(3);

document.getElementById("Speedslider").value = Speed_start;
document.getElementById("Speedval").textContent = Speed_start.toFixed(1) + "×";

document.getElementById("Vslider").value = Va_start;
document.getElementById("Vval").textContent = Va_start.toFixed(2);

document.getElementById("Vfslider").value = Vf_start;
document.getElementById("Vfval").textContent = Vf_start.toFixed(2);

document.getElementById("SepXslider").value = SepX_start;
document.getElementById("SepXval").textContent = SepX_start;

document.getElementById("SepYslider").value = SepY_start;
document.getElementById("SepYval").textContent = SepY_start;

const canvas = document.getElementById("lattice");
const ctx = canvas.getContext("2d");
const W = canvas.width, H = canvas.height;

let dx, dy, s, spins;
let bg_color = "#bbbbbb";

// one color per bit [e1 red, e2 green, e3 blue]
const colors = ["#a8003b", "#417865", "#0379ee"];

///////////////////////////////////////////////////////////////
//
//  Honeycomb with horizontal edges. Columns x have width 1.5*s; column x is shifted down
//  by x/2 rows. Each edge stores a 3-bit mask, bit i belonging to toric code i.
//
//      B(x-1,y)                 dir 0: A(x,y) -- B(x,y)        (right)
//           \                   dir 1: A(x,y) -- B(x-1,y)      (up-left)
//           1\     0            dir 2: A(x,y) -- B(x-1,y+1)    (down-left)
//            A(x,y)-----B(x,y)
//           2/
//           /
//      B(x-1,y+1)
//
//  So B(x,y) touches (x,y,0) left, (x+1,y,1) down-right, (x+1,y-1,2) up-right.
//
//  Face (x,y) has A(x,y)--B(x,y) as its top edge:
//    top (x,y,0), bottom (x,y+1,0), upper-left (x,y,2), lower-left (x,y+1,1),
//    upper-right (x+1,y,1), lower-right (x+1,y,2)
//
//  Sliding directions (report): e1 up, e2 down-right, e3 down-left.
//
///////////////////////////////////////////////////////////////

function initLattice() {
  spins = new Uint8Array(3*L*L);
  dx = W / L;               // column width = 1.5 * bond length
  s = dx / 1.5;             // bond length
  dy = Math.sqrt(3) * s;    // vertical period per y step
}

function index_from_coords(x, y, dir) {
  return ((x+L) % L)*L*3 + ((y+L) % L)*3 + dir
}

function get_spin(x, y, dir) {
  return spins[index_from_coords(x, y, dir)];
}

// flux mask of an edge: bit i is set if spin i disagrees with both other spins (type-i flux)
function get_flux(spin) {
  const majority = (spin & 1) + (spin >> 1 & 1) + (spin >> 2 & 1) >= 2 ? 7 : 0;
  return spin ^ majority;
}

// anyon masks at the two vertices of a unit cell
function anyon_A(x, y) {
  return get_spin(x, y, 0) ^ get_spin(x, y, 1) ^ get_spin(x, y, 2);
}

function anyon_B(x, y) {
  return get_spin(x, y, 0) ^ get_spin(x+1, y, 1) ^ get_spin(x+1, y-1, 2);
}

// anyon mask at the B end of edge (x,y,dir)
function anyon_B_end(x, y, dir) {
  if (dir === 0) return anyon_B(x, y);
  if (dir === 1) return anyon_B(x-1, y);
  return anyon_B(x-1, y+1);
}

// indices of the six edges of face (x,y), clockwise from the top:
//   0 top, 1 upper-right, 2 lower-right, 3 bottom, 4 lower-left, 5 upper-left
function face_edges(x, y) {
  return [index_from_coords(x, y, 0), index_from_coords(x+1, y, 1),
          index_from_coords(x+1, y, 2), index_from_coords(x, y+1, 0),
          index_from_coords(x, y+1, 1), index_from_coords(x, y, 2)];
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

// edge cool: zero-T Glauber over the 8 states of a random edge (its flux + anyons at its two
// endpoints), choosing uniformly among the lowest-energy states
function edge_cool() {
  const x = Math.floor(Math.random() * L);
  const y = Math.floor(Math.random() * L);
  const dir = Math.floor(Math.random() * 3);
  const i = index_from_coords(x, y, dir);
  let best = Infinity, choices = [];
  for (let st = 0; st < 8; st++) {
    spins[i] = st;
    const e = energy_near_edge(x, y, dir);
    if (e < best) { best = e; choices = [st]; }
    else if (e === best) choices.push(st);
  }
  spins[i] = choices[Math.floor(Math.random() * choices.length)];
}

// face cool: zero-T Glauber over the 8 products of B_f^i on a random hexagon, minimizing
// the flux on its six edges. Anyons are untouched.
function face_cool() {
  const edges = face_edges(Math.floor(Math.random() * L), Math.floor(Math.random() * L));
  let best = Infinity, choices = [];
  for (let m = 0; m < 8; m++) {
    const e = edges.reduce((sum, i) => sum + mask_to_energy(get_flux(spins[i] ^ m)), 0);
    if (e < best) { best = e; choices = [m]; }
    else if (e === best) choices.push(m);
  }
  const m = choices[Math.floor(Math.random() * choices.length)];
  for (const i of edges) spins[i] ^= m;
}

// noise: apply X_e^i for a random edge and colour
function noise() {
  spins[Math.floor(Math.random() * 3*L*L)] ^= 1 << Math.floor(Math.random() * 3);
}

// Backward vertex: its three edges carry flux of types 1,2,3, each type-i edge pointing
// against e_i. The nucleation move applies B^i to the face in the +e_i direction (the one
// of the three faces at the vertex that does not contain the type-i edge).
//   A(x,y): type 1 on (x,y,2), type 2 on (x,y,1), type 3 on (x,y,0);
//           +e1 face (x,y-1), +e2 face (x,y), +e3 face (x-1,y)
//   B(x,y): type 1 on (x+1,y,1), type 2 on (x,y,0), type 3 on (x+1,y-1,2);
//           +e1 face (x,y-1), +e2 face (x+1,y-1), +e3 face (x,y)
function try_nucleate(edges, faces) {
  for (let i = 0; i < 3; i++) {
    if (get_flux(spins[edges[i]]) !== 1 << i) return;
  }
  for (let i = 0; i < 3; i++) {
    for (const e of face_edges(faces[i][0], faces[i][1])) spins[e] ^= 1 << i;
  }
}

// anyon slide at a random vertex: each e_i there moves over the unique edge with positive
// overlap with e_i (30 degrees off). With no anyons, try the nucleation move instead.
//   A(x,y): e1 up-left (x,y,1), e2 right (x,y,0), e3 down-left (x,y,2)
//   B(x,y): e1 up-right (x+1,y-1,2), e2 down-right (x+1,y,1), e3 left (x,y,0)
function anyon_slide() {
  const x = Math.floor(Math.random() * L);
  const y = Math.floor(Math.random() * L);
  if (Math.random() < 0.5) {
    const a = anyon_A(x, y);
    if (a & 1) spins[index_from_coords(x, y, 1)] ^= 1;
    if (a & 2) spins[index_from_coords(x, y, 0)] ^= 2;
    if (a & 4) spins[index_from_coords(x, y, 2)] ^= 4;
    if (!a && nucleate) {
      try_nucleate([index_from_coords(x, y, 2), index_from_coords(x, y, 1), index_from_coords(x, y, 0)],
                   [[x, y-1], [x, y], [x-1, y]]);
    }
  } else {
    const b = anyon_B(x, y);
    if (b & 1) spins[index_from_coords(x+1, y-1, 2)] ^= 1;
    if (b & 2) spins[index_from_coords(x+1, y, 1)] ^= 2;
    if (b & 4) spins[index_from_coords(x, y, 0)] ^= 4;
    if (!b && nucleate) {
      try_nucleate([index_from_coords(x+1, y, 1), index_from_coords(x, y, 0), index_from_coords(x+1, y-1, 2)],
                   [[x, y-1], [x+1, y-1], [x, y]]);
    }
  }
}

// flux slide on a random face and random colour i: apply B_f^i if at least two of the three
// edges on the -e_i side carry type-i flux. In face_edges order the -e_i sides are
//   -e1: bottom, lower-left, lower-right   -e2: upper-left, top, lower-left
//   -e3: upper-right, top, lower-right
const trailing = [[3, 4, 2], [5, 0, 4], [1, 0, 2]];
function flux_slide() {
  const edges = face_edges(Math.floor(Math.random() * L), Math.floor(Math.random() * L));
  const i = Math.floor(Math.random() * 3);
  const bit = 1 << i;
  const n = trailing[i].filter(j => get_flux(spins[edges[j]]) === bit).length;
  if (n >= 2) {
    for (const e of edges) spins[e] ^= bit;
  }
}

// One time step = N_f face cools + N_e edge cools + 3 v_f N_f flux slides + v_a N_v anyon
// slides + 3 p N_e noise flips, randomly interleaved.
function step() {
  const NF = L*L, NE = 3*L*L, NV = 2*L*L;
  const R1 = NF, R2 = R1 + NE, R3 = R2 + 3*vf*NF, R4 = R3 + va*NV, Rtot = R4 + 3*p*NE;
  t_acc += speed * Rtot;
  while (t_acc >= 1) {
    const u = Math.random() * Rtot;
    if (u < R1) face_cool();
    else if (u < R2) edge_cool();
    else if (u < R3) flux_slide();
    else if (u < R4) anyon_slide();
    else noise();
    t_acc -= 1;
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
  for (let x = 0; x < L; x++) {
    for (let y = 0; y < L; y++) {
      // A site position, with the rhombic cell folded back into the canvas
      const px = x * dx;
      const py = ((((y + x/2) % L) + L) % L) * dy;
      draw_bond(px, py, px + s, py, get_spin(x, y, 0));
      draw_bond(px, py, px - s/2, py - dy/2, get_spin(x, y, 1));
      draw_bond(px, py, px - s/2, py + dy/2, get_spin(x, y, 2));
    }
  }
  for (let x = 0; x < L; x++) {
    for (let y = 0; y < L; y++) {
      const px = x * dx;
      const py = ((((y + x/2) % L) + L) % L) * dy;
      draw_anyons(px, py, anyon_A(x, y));
      draw_anyons(px + s, py, anyon_B(x, y));
    }
  }
}

function loop() {
  if (running) {
    step();
    draw();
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
  va = parseFloat(e.target.value);
  document.getElementById("Vval").textContent = va.toFixed(2);
});

document.getElementById("Vfslider").addEventListener("input", e => {
  vf = parseFloat(e.target.value);
  document.getElementById("Vfval").textContent = vf.toFixed(2);
});

document.getElementById("toggleBtn").addEventListener("click", () => {
  running = !running;
  document.getElementById("toggleBtn").textContent = running ? "⏸️ Pause" : "▶️ Start";
});

document.getElementById("resetBtn").addEventListener("click", () => {
  initLattice();
  draw();
});

// creates a pair of anyons with mask bit at two B vertices separated by sep_x columns
// horizontally and sep_y rows vertically, centered on the middle of the lattice.
// Horizontal steps alternate B(x,y) -> up-right -> right -> B(x+1,y-1) and
// B(x,y) -> down-right -> right -> B(x+1,y), the armchair string of the report.
// Vertical steps go straight up: B(x,y) -> A(x+1,y-1) -> B(x,y-1).
function create_pair(bit) {
  let x = Math.floor(L/2) - Math.floor(sep_x/2);
  let y = Math.floor(L/2) + Math.floor(sep_y/2) - Math.floor(x/2);   // screen row y + x/2 ~ L/2 + sep_y/2
  for (let i = 0; i < sep_x; i++) {
    if (i % 2 === 0) {
      spins[index_from_coords(x+1, y-1, 2)] ^= bit;
      spins[index_from_coords(x+1, y-1, 0)] ^= bit;
      y--;
    } else {
      spins[index_from_coords(x+1, y, 1)] ^= bit;
      spins[index_from_coords(x+1, y, 0)] ^= bit;
    }
    x++;
  }
  for (let j = 0; j < sep_y; j++) {
    spins[index_from_coords(x+1, y-1, 1)] ^= bit;
    spins[index_from_coords(x+1, y-1, 2)] ^= bit;
    y--;
  }
  draw();
}

document.getElementById("e1e2e3").addEventListener("click", () => create_pair(7));
document.getElementById("e1").addEventListener("click", () => create_pair(1));

// one time step of sliding moves only (at unit rates): N_v anyon slides and 3 N_f flux slides
document.getElementById("slideBtn").addEventListener("click", () => {
  for (let n = 0; n < 2*L*L; n++) anyon_slide();
  for (let n = 0; n < 3*L*L; n++) flux_slide();
  draw();
});

// one time step of cooling only: N_e edge cools and N_f face cools, interleaved
document.getElementById("decodeBtn").addEventListener("click", () => {
  for (let n = 0; n < L*L; n++) {
    edge_cool();
    edge_cool();
    edge_cool();
    face_cool();
  }
  draw();
});

document.getElementById("nucleate").addEventListener("change", e => {
  nucleate = e.target.checked;
});

document.getElementById("showSpins").addEventListener("change", e => {
  show_spins = e.target.checked;
  draw();
});

// Initialize
initLattice();
document.getElementById("e1e2e3").click();
draw();
loop();
