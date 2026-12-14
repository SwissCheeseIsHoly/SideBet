export const sports = [
  {
    id: "motocross",
    label: "Motocross",
    question: "Will Kai land a whip on the first try?",
    alt: "A motocross rider whips a dirt bike sideways in midair.",
  },
  {
    id: "surfing",
    label: "Surfing",
    question: "Can Nico ride this wave for 10 seconds?",
    alt: "A surfer carves a turn on the face of a wave.",
  },
  {
    id: "hurdles",
    label: "Hurdles",
    question: "Will Nia clear all ten hurdles?",
    alt: "A sprinter strides over a hurdle at full speed.",
  },
  {
    id: "skateboarding",
    label: "Skateboarding",
    question: "Can Josh land three kickflips in a row?",
    alt: "A skateboarder catches air above a concrete bowl.",
  },
  {
    id: "cliff-diving",
    label: "Cliff diving",
    question: "Will Alex score a 9 on the first dive?",
    alt: "A cliff diver folds into a pike above the waves.",
  },
  {
    id: "mountain-biking",
    label: "Mountain biking",
    question: "Can Sam beat his two-minute trail time?",
    alt: "A downhill mountain biker leans into a tight turn.",
  },
  {
    id: "pole-vault",
    label: "Pole vault",
    question: "Will Zoe clear four meters today?",
    alt: "A pole vaulter turns over the crossbar, pushing off the pole.",
  },
] as const;

export type Sport = (typeof sports)[number];

const storageKey = "sidebet_home_sport";
let lastSport: string | null = null;
let memoryOnly = false;

export function rememberSport(index: number) {
  const sport = sports[index];
  if (!sport) return;
  lastSport = sport.id;
  if (memoryOnly) return;
  try {
    localStorage.setItem(storageKey, lastSport);
  } catch {
    // A full or restricted store can still return stale data on reads.
    memoryOnly = true;
  }
}

export function nextSportIndex() {
  if (!memoryOnly) {
    try {
      lastSport = localStorage.getItem(storageKey);
    } catch {
      memoryOnly = true;
    }
  }
  const previous = sports.findIndex((sport) => sport.id === lastSport);
  const next =
    previous === -1
      ? Math.floor(Math.random() * sports.length)
      : (previous + 1) % sports.length;
  rememberSport(next);
  return next;
}
