export const sports = [
  {
    id: "motocross",
    question: "Will Kai land a whip on the first try?",
    alt: "A motocross rider whips a dirt bike sideways in midair.",
  },
  {
    id: "surfing",
    question: "Can Nico ride this wave for 10 seconds?",
    alt: "A surfer carves a turn on the face of a wave.",
  },
  {
    id: "hurdles",
    question: "Will Nia clear all ten hurdles?",
    alt: "A sprinter strides over a hurdle at full speed.",
  },
  {
    id: "skateboarding",
    question: "Can Josh land three kickflips in a row?",
    alt: "A skateboarder catches air above a concrete bowl.",
  },
  {
    id: "cliff-diving",
    question: "Will Alex score a 9 on the first dive?",
    alt: "A cliff diver folds into a pike above the waves.",
  },
  {
    id: "mountain-biking",
    question: "Can Sam beat his two-minute trail time?",
    alt: "A downhill mountain biker leans into a tight turn.",
  },
  {
    id: "pole-vault",
    question: "Will Zoe clear four meters today?",
    alt: "A pole vaulter turns over the crossbar, pushing off the pole.",
  },
] as const;

export type Sport = (typeof sports)[number];

// Each player gets a separate shuffled set on this browser. Before login
// the visitor gets a guest set. Only sport IDs are saved, never bet data.
const lastKey = "sidebet_home_sport";
const fallback = new Map<string, string>();
let memoryOnly = false;

function read(key: string) {
  if (!memoryOnly) {
    try {
      return localStorage.getItem(key);
    } catch {
      memoryOnly = true;
    }
  }
  return fallback.get(key);
}

function save(key: string, value: string) {
  fallback.set(key, value);
  if (memoryOnly) return;
  try {
    localStorage.setItem(key, value);
  } catch {
    memoryOnly = true;
  }
}

export function chooseSport(userId: string | null, displayed?: Sport): Sport {
  const historyKey = lastKey + ":" + (userId || "guest");
  const history = read(historyKey)?.split(",") ?? [];
  const lastOnDevice = read(lastKey);
  // Start a new round after showing all seven. Skip the last photo
  // even at a round boundary and when upgrading from the old rotation.
  let choices = sports.filter((sport) => !history.includes(sport.id));
  if (!choices.length) {
    const previous = history.at(-1);
    history.length = 0;
    choices = sports.filter((sport) => sport.id !== previous);
  }
  // Keep the public shot through sign-in if this player hasn't seen it yet.
  const sameShot =
    displayed && choices.find((sport) => sport.id === displayed.id);
  const fresh = choices.filter((sport) => sport.id !== lastOnDevice);
  const pool = fresh.length ? fresh : choices;
  const selected = sameShot ?? pool[Math.floor(Math.random() * pool.length)];
  save(historyKey, [...history, selected.id].join(","));
  save(lastKey, selected.id);
  return selected;
}
