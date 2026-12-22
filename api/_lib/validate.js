// Pure validation helpers shared by every API handler. No I/O here.

export const COLORS = [
  "White", "Black", "Silver", "Red", "Blue", "Green", "Yellow", "Orange", "Brown", "Beige", "Other",
];

const str = (v) => (typeof v === "string" ? v : "");

export function normalizePlate(s) {
  return str(s).toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function isValidPlate(p) {
  return /^[A-Z0-9]{2,10}$/.test(str(p));
}

// Singapore handphone: 8 digits starting with 8 or 9, optional +65. Returns 8 digits or null.
export function parsePhone(s) {
  let d = str(s).replace(/[\s-]/g, "");
  if (d.startsWith("+65")) d = d.slice(3);
  return /^[89]\d{7}$/.test(d) ? d : null;
}

export function formatPhone(p) {
  return `${p.slice(0, 4)} ${p.slice(4)}`;
}

export function escapeLike(s) {
  return str(s).replace(/[\\%_]/g, (m) => "\\" + m);
}

export function validateCar(input) {
  const i = input && typeof input === "object" ? input : {};
  const errors = {};

  const firstName = str(i.firstName).trim();
  if (!firstName || firstName.length > 40 || /^\d+$/.test(firstName)) {
    errors.firstName = "Enter your first name (up to 40 characters).";
  }

  const plate = normalizePlate(i.plate);
  if (!isValidPlate(plate)) errors.plate = "Enter a valid plate (letters and digits, 2 to 10).";

  let color = str(i.color).trim();
  if (color === "Other") {
    color = str(i.otherColor).trim();
    if (!color || color.length > 20) errors.color = "Tell us the color (up to 20 characters).";
  } else if (!COLORS.includes(color)) {
    errors.color = "Choose a color.";
  }

  const phone = parsePhone(i.phone);
  if (!phone) errors.phone = "Enter an 8-digit handphone number starting with 8 or 9.";

  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { firstName, plate, color, phone } };
}
