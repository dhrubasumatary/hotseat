export type PersonaId = "vc" | "hn" | "buyer";

export interface PersonaConfig {
  id: PersonaId;
  name: string;
  shortRole: string;
  fullRole: string;
  accent: string;
  hint: string;
  standbyQuips: string[];
}

export const PERSONA_LIST: PersonaConfig[] = [
  {
    id: "vc",
    name: "Marcus Vance",
    shortRole: "Razor Capital",
    fullRole: "General Partner · Razor Capital",
    accent: "#C8231C",
    hint: "Will shred your moat, margins & churn",
    standbyQuips: [
      "Checking if your landing page is just a Linear clone…",
      "Hunting for your real moat behind the adjectives…",
      "Pulling Reddit threads your marketing team buried…",
      "Calculating how fast an incumbent clones this…",
    ],
  },
  {
    id: "hn",
    name: "Skeptical_Dev",
    shortRole: "Orange Site",
    fullRole: "Top-Commenter · Orange Site",
    accent: "#D45500",
    hint: "Will call you a wrapper & link an OSS clone",
    standbyQuips: [
      "Checking if this is an OpenAI wrapper in a trench coat…",
      "Searching GitHub for the free self-hosted version…",
      "Preparing questions about latency, lock-in & pricing…",
      "Reading your H1 with maximum skepticism…",
    ],
  },
  {
    id: "buyer",
    name: "Diane Kowalski",
    shortRole: "Fortune 500",
    fullRole: "VP Procurement · Fortune 500",
    accent: "#1E40AF",
    hint: "Will bury you in SOC2, ROI & procurement",
    standbyQuips: [
      "Sending your site to security review (they already hate it)…",
      "Comparing your pricing page against a free spreadsheet…",
      "Checking if your company will exist in 3 years…",
      "Sharpening the procurement red pen…",
    ],
  },
];

export const PERSONAS: Record<PersonaId, PersonaConfig> = {
  vc: PERSONA_LIST[0],
  hn: PERSONA_LIST[1],
  buyer: PERSONA_LIST[2],
};

export function getPersona(id?: PersonaId | null): PersonaConfig {
  return PERSONAS[id ?? "vc"] ?? PERSONAS.vc;
}
