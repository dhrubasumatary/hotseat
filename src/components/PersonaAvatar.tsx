import { getPersona, type PersonaId } from "../utils/personas";

export type AvatarReaction = "idle" | "speaking" | "angry" | "impressed";

interface PersonaAvatarProps {
  persona?: PersonaId;
  size?: number;
  reaction?: AvatarReaction;
  className?: string;
}

export function PersonaAvatar({
  persona = "vc",
  size = 36,
  reaction = "idle",
  className = "",
}: PersonaAvatarProps) {
  const cfg = getPersona(persona);
  const browTilt =
    reaction === "angry" ? 3.5 : reaction === "impressed" ? -2.5 : 0;
  const mouthPath =
    reaction === "speaking"
      ? "M25 46 Q32 52 39 46 Q32 42 25 46 Z"
      : reaction === "angry"
      ? "M25 48 Q32 43 39 48"
      : reaction === "impressed"
      ? "M25 45 Q32 51 39 45"
      : "M26 46 L38 46";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={`persona-avatar ${reaction} ${className}`}
      style={{ flexShrink: 0, display: "block" }}
    >
      {/* Clean geometric badge backing */}
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="14"
        fill="#151519"
        stroke={reaction === "speaking" || reaction === "angry" ? cfg.accent : "rgba(255,255,255,0.12)"}
        strokeWidth="2.5"
      />
      {/* Head / bust silhouette */}
      <path
        d="M14 60 C16 49 24 46 32 46 C40 46 48 49 50 60"
        fill={cfg.accent}
        fillOpacity={persona === "buyer" ? "0.85" : "0.72"}
      />
      <circle cx="32" cy="32" r="16" fill="#F5F1E8" />

      {/* Persona-specific hair/top cap */}
      {persona === "vc" && (
        <path d="M16 28 C17 14 47 13 48 28 L44 23 L22 23 Z" fill="#12100E" />
      )}
      {persona === "hn" && (
        <path d="M16 30 C16 14 48 14 48 30 C44 21 20 21 16 30 Z" fill="#2A2622" />
      )}
      {persona === "buyer" && (
        <path d="M15 35 C15 13 49 13 49 35 L46 27 C40 20 24 20 18 27 Z" fill="#1D1B1A" />
      )}

      {/* Reactive eyebrows */}
      <line
        x1="20"
        y1={24 - browTilt * 0.4}
        x2="29"
        y2={24 + browTilt * 0.8}
        stroke={persona === "hn" ? cfg.accent : "#12100E"}
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <line
        x1="35"
        y1={24 + browTilt * 0.8}
        x2="44"
        y2={24 - browTilt * 0.4}
        stroke={persona === "hn" ? cfg.accent : "#12100E"}
        strokeWidth="2.6"
        strokeLinecap="round"
      />

      {/* Signature eyewear sigil */}
      {persona === "vc" && (
        /* Sharp geometric shades */
        <g>
          <polygon points="18,28 30,28 28,36 20,35" fill="#12100E" />
          <polygon points="34,28 46,28 44,35 36,36" fill="#12100E" />
          <line x1="30" y1="30" x2="34" y2="30" stroke={cfg.accent} strokeWidth="2.2" />
          <line x1="20" y1="30" x2="24" y2="33" stroke="rgba(255,255,255,0.45)" strokeWidth="1.4" />
        </g>
      )}
      {persona === "hn" && (
        /* Square terminal glasses */
        <g>
          <rect x="19" y="27" width="11" height="9" rx="2" fill="#12100E" stroke={cfg.accent} strokeWidth="1.8" />
          <rect x="34" y="27" width="11" height="9" rx="2" fill="#12100E" stroke={cfg.accent} strokeWidth="1.8" />
          <line x1="30" y1="31" x2="34" y2="31" stroke={cfg.accent} strokeWidth="2" />
          <text x="24.5" y="34" textAnchor="middle" fill="#FF8C42" fontSize="6" fontFamily="monospace" fontWeight="700">
            &gt;
          </text>
          <text x="39.5" y="34" textAnchor="middle" fill="#FF8C42" fontSize="6" fontFamily="monospace" fontWeight="700">
            _
          </text>
        </g>
      )}
      {persona === "buyer" && (
        /* Classic round glasses */
        <g>
          <circle cx="24.5" cy="31.5" r="5" fill="rgba(30,64,175,0.14)" stroke="#12100E" strokeWidth="2.2" />
          <circle cx="39.5" cy="31.5" r="5" fill="rgba(30,64,175,0.14)" stroke="#12100E" strokeWidth="2.2" />
          <line x1="29.5" y1="31.5" x2="34.5" y2="31.5" stroke="#12100E" strokeWidth="2" />
          <circle cx="24.5" cy="31.5" r="1.6" fill="#12100E" />
          <circle cx="39.5" cy="31.5" r="1.6" fill="#12100E" />
        </g>
      )}

      {/* Reactive mouth */}
      <path
        d={mouthPath}
        stroke="#12100E"
        strokeWidth="2.4"
        strokeLinecap="round"
        fill={reaction === "speaking" ? cfg.accent : "none"}
      />

      {/* Diane red-pen slash when angry */}
      {persona === "buyer" && reaction === "angry" && (
        <line
          x1="46"
          y1="10"
          x2="56"
          y2="24"
          stroke="#C8231C"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}
