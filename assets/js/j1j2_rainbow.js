// --- constants ---
const L_start = 50;
const h_start = 0;
const J2_start = 0;
const Speed_start = 1.0;

// --- mutable variables ---
let L = L_start;
let h = h_start;
let speed = Speed_start;
let running = true;    // pause / resume toggle
let m = 3;             // number of nontrivial colors
let J2 = J2_start;     // coupling for the J2 vertex term
let counter = 0;

// --- initialize UI elements ---
document.querySelector(`input[name="mradio"][value="${m}"]`).checked = true;

document.getElementById("Lslider").value = L_start;
document.getElementById("Lval").textContent = L_start;

document.getElementById("hslider").value = h_start;
document.getElementById("hval").textContent = h_start.toFixed(2);

document.getElementById("J2slider").value = J2_start;
document.getElementById("J2val").textContent = J2_start.toFixed(2);

document.getElementById("Speedslider").value = Speed_start;
document.getElementById("Speedval").textContent = Speed_start.toFixed(1) + "×";

const canvas = document.getElementById("lattice");
const ctx = canvas.getContext("2d");
const W = canvas.width, H = canvas.height;

let dx, dy; // pixel size of each lattice cell
let spins; // array of spins, length 2*L*L, first L*L are horizontal edges, second L*L are vertical edges
           // spin states are 0, 1, 2, 4, to allow for bit tricks

// color array [black, red, green, pink (error), blue]
const colors = ["#000000", "#a8003b", "#417865", "#f379ee", "#0379ee"];

function initLattice() {
  spins = Array(2*L*L).fill(0);
  dx = W / L;
  dy = H / L;
}

// getters and setters for horizontal and vertical edges
function index_from_coords(x, y, dir) {
  return ((x+L) % L)*L*2 + ((y+L) % L)*2 + dir
}

function get_spin(x, y, dir) {
  return spins[index_from_coords(x, y, dir)];
}

function set_spin(x, y, dir, value) {
  spins[index_from_coords(x, y, dir)] = value;
}

function draw() {
  ctx.clearRect(0, 0, W, H);
  ctx.strokeStyle = "#000";
  for (let y = 0; y < L; y++) {
    for (let x = 0; x < L; x++) {
      // top horizontal edge
      ctx.lineWidth = get_spin(x, y, 0) ? 3 : 1;
      ctx.strokeStyle = colors[get_spin(x, y, 0)];
      ctx.beginPath();
      ctx.moveTo(x * dx, y * dy);
      ctx.lineTo((x + 1) * dx, y * dy);
      ctx.stroke();

      // left vertical edge
      ctx.lineWidth = get_spin(x, y, 1) ? 3 : 1;
      ctx.strokeStyle = colors[get_spin(x, y, 1)];
      ctx.beginPath();
      ctx.moveTo(x * dx, y * dy);
      ctx.lineTo(x * dx, (y + 1) * dy);
      ctx.stroke();
    }
  }
}

// OR of the four spins on plaquette (x, y), i.e. the set of colors present
function face_mask(x, y) {
  return get_spin(x, y, 0) | get_spin(x+1, y, 1) | get_spin(x, y+1, 0) | get_spin(x, y, 1);
}

// 1 if plaquette (x, y) has more than one nontrivial color, 0 otherwise
function face_lookup(x, y) {
  const mask = face_mask(x, y);
  return (mask & (mask - 1)) !== 0 ? 1 : 0;
}

// at a vertex, return 1 if two horizontal edges are trivial and two vertical
// are nontrivial (or vice versa), 
function J2_local(x, y) {
  if (J2 === 0) return 0;
  let a = get_spin(x, y, 0);
  let b = get_spin(x, y, 1);
  let c = get_spin(x-1, y, 0);
  let d = get_spin(x, y-1, 1);
  let h_count = (a > 0) + (c > 0);
  let v_count = (b > 0) + (d > 0);
  return ((h_count === 2 && v_count === 0) || (h_count === 0 && v_count === 2)) ? 1 : 0;
}

function total_alignment() {
  let total = 3;
  for (let x = 0; x < L; x++) {
    for (let y = 0; y < L; y++) {
      total += face_lookup(x, y);
    }
  }
  return total;
}

function glauber_four() {
  const x = Math.floor(Math.random() * L);
  const y = Math.floor(Math.random() * L);

  let old_a = get_spin(x, y, 0);
  let old_b = get_spin(x+1, y, 1);
  let old_c = get_spin(x, y+1, 0);
  let old_d = get_spin(x, y, 1);

  let mask = old_a | old_b | old_c | old_d; // get all the nontrivial colors
  if (mask & (mask - 1)) return;   // two different colors present
  // now mask is either 0 (all spins trivial) or the one spin value

  // if all spins match, then set to a uniformly random state in {0, 1, 2, 4, ...}
  // (includes e.g. all red -> all blue directly, needed for detailed balance)
  if (old_a == old_b && old_b == old_c && old_c == old_d) {
    const r = Math.floor(Math.random() * (m+1));
    const target = r === 0 ? 0 : 1 << (r-1);
    mask = old_a ^ target;  // so that new = mask ^ old_a = target
  }

  let tot_h_before = (old_a > 0) + (old_b > 0) + (old_c > 0) + (old_d > 0);
  // the flip changes edges at all four corners of plaquette (x, y), so sum their vertex terms
  let tot_J2_before = J2 !== 0 ? J2_local(x, y) + J2_local(x+1, y) + J2_local(x, y+1) + J2_local(x+1, y+1) : 0;

  let new_a = mask ^ old_a;
  let new_b = mask ^ old_b;
  let new_c = mask ^ old_c;
  let new_d = mask ^ old_d;

  // tentatively flip the spins
  set_spin(x, y, 0, new_a);
  set_spin(x+1, y, 1, new_b);
  set_spin(x, y+1, 0, new_c);
  set_spin(x, y, 1, new_d);

  let tot_h_after = (new_a > 0) + (new_b > 0) + (new_c > 0) + (new_d > 0);
  let tot_J2_after = J2 !== 0 ? J2_local(x, y) + J2_local(x+1, y) + J2_local(x, y+1) + J2_local(x+1, y+1) : 0;

  let dE = h * (tot_h_after - tot_h_before) + J2 * (tot_J2_before - tot_J2_after);
  // console.log("(" + String(old_a) + String(old_b) + String(old_c) + String(old_d) + ") -> (" + String(new_a) + String(new_b) + String(new_c) + String(new_d) + ")" , x, y, dE, 1.0/(1.0+Math.exp(dE)))

  if (Math.random() > 1.0/(1.0+Math.exp(dE))) {
    // reject the flip, restore old spins
    set_spin(x, y, 0, old_a);
    set_spin(x+1, y, 1, old_b);
    set_spin(x, y+1, 0, old_c);
    set_spin(x, y, 1, old_d);
  }

}

function step() {
  const updates = Math.floor(speed * L * L);
  for (let n = 0; n < updates; n++) {
    glauber_four();
  }

  // console.log("step " + String(counter++), "alignment", total_alignment());
}

function loop() {
  if (running) {
    step();
    draw();
    // const e = totalEnergy();
    // document.getElementById("Edisp").textContent = e.toFixed(3);
  }
  requestAnimationFrame(loop);
}

// UI controls
// changing m resets the lattice, so no spins of a now-missing color are left behind
for (const radio of document.querySelectorAll('input[name="mradio"]')) {
  radio.addEventListener("change", e => {
    m = parseInt(e.target.value);
    initLattice();
    draw();
  });
}

document.getElementById("Lslider").addEventListener("input", e => {
  L = parseInt(e.target.value);
  if (L > 100) colors[0] = "transparent"; // change background to clear for large L
  else colors[0] = "#000000";
  document.getElementById("Lval").textContent = L;
  initLattice();
});

document.getElementById("hslider").addEventListener("input", e => {
  h = parseFloat(e.target.value);
  document.getElementById("hval").textContent = h.toFixed(2);
});

document.getElementById("J2slider").addEventListener("input", e => {
  J2 = parseFloat(e.target.value);
  document.getElementById("J2val").textContent = J2.toFixed(2);
});

document.getElementById("Speedslider").addEventListener("input", e => {
  speed = parseFloat(e.target.value);
  document.getElementById("Speedval").textContent = speed.toFixed(1) + "×";
});

document.getElementById("toggleBtn").addEventListener("click", () => {
  running = !running;
  document.getElementById("toggleBtn").textContent = running ? "⏸️ Pause" : "▶️ Resume";
});

document.getElementById("resetBtn").addEventListener("click", () => {
  counter = 0;
  initLattice();
  draw();
});

document.getElementById("insertLine").addEventListener("click", () => {
  initLattice();
  // insert a random horizontal line of spins
  const y = Math.floor(Math.random() * L);
  const spin_value = 1 << Math.floor(Math.random() * m);  // one of 1, 2, 4, ...
  for (let x = 0; x < L; x++) {
    set_spin(x, y, 0, spin_value);
  }
  draw();
});

// Initialize
initLattice();
draw();
loop();
