import type { AgentRole } from '@shared/agents'
import { AGENT_COLORS } from '@shared/agents'

export type AvatarState = 'idle' | 'thinking' | 'working' | 'done'

/**
 * Small cartoon characters, one per role, drawn as SVG so they stay sharp and follow the agent's colour.
 * They are friendly lab characters, deliberately not doctors: no white coats, no stethoscopes.
 * Animations (blink, thinking dots, working bounce) stop when the system asks for reduced motion.
 */
const SKIN = '#f1c9a5'
const SKIN_SHADE = '#e2b48c'
const INK = '#2b2b33'


/** Characters a custom agent can choose. Animals and a few extra people, in the same flat style as the role avatars. */
const CREATURES = ['cat', 'fox', 'bear', 'owl', 'bunny', 'astronaut']
const OWN_EYES = ['owl', 'astronaut']
const HUMANS: string[] = ['analyst', 'helper', 'scientist', 'bioinfo', 'researcher']

function Creature({ id, c }: { id: string; c: string }): JSX.Element {
  switch (id) {
    case 'cat':
      return (
        <g>
          <path d="M18 28L19 10l12 10zM46 28L45 10 33 20z" fill="#f0b27a" />
          <path d="M21 24l.8-9 6 5zM43 24l-.8-9-6 5z" fill="#f7c6c0" />
          <ellipse cx="32" cy="35" rx="15.5" ry="14" fill="#f0b27a" />
          <path d="M26 20l1 4M32 19v4M38 20l-1 4" stroke="#c98a52" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M30 39l2 2 2-2z" fill="#e58f95" />
          <path d="M19 40l-7-1M19 43l-7 2M45 40l7-1M45 43l7 2" stroke="#8a6a4a" strokeWidth="1" strokeLinecap="round" />
        </g>
      )
    case 'fox':
      return (
        <g>
          <path d="M17 30L16 8l14 13zM47 30L48 8 34 21z" fill="#ee8a3a" />
          <path d="M20 22l-.5-8 6 5zM44 22l.5-8-6 5z" fill="#3a2a24" />
          <ellipse cx="32" cy="35" rx="15.5" ry="14" fill="#ee8a3a" />
          <path d="M17 38c5 1 10 5 15 11 5-6 10-10 15-11-1 8-7 14-15 14s-14-6-15-14z" fill="#fff6ea" />
          <ellipse cx="32" cy="42" rx="2.4" ry="1.8" fill="#2b2b33" />
        </g>
      )
    case 'bear':
      return (
        <g>
          <circle cx="19" cy="21" r="6.5" fill="#9a6a45" />
          <circle cx="45" cy="21" r="6.5" fill="#9a6a45" />
          <circle cx="19" cy="21" r="3.2" fill="#d9a77c" />
          <circle cx="45" cy="21" r="3.2" fill="#d9a77c" />
          <ellipse cx="32" cy="35" rx="15.5" ry="15" fill="#9a6a45" />
          <ellipse cx="32" cy="41" rx="6.5" ry="5" fill="#e4bf9a" />
          <ellipse cx="32" cy="39" rx="2.4" ry="1.7" fill="#2b2b33" />
        </g>
      )
    case 'bunny':
      return (
        <g>
          <rect x="21" y="2" width="7" height="25" rx="3.5" fill="#f4ece6" />
          <rect x="36" y="2" width="7" height="25" rx="3.5" fill="#f4ece6" />
          <rect x="23" y="6" width="3" height="17" rx="1.5" fill="#f5b8c4" />
          <rect x="38" y="6" width="3" height="17" rx="1.5" fill="#f5b8c4" />
          <ellipse cx="32" cy="36" rx="14.5" ry="13.5" fill="#f4ece6" />
          <path d="M30.4 39.6h3.2l-1.6 2z" fill="#f08aa0" />
        </g>
      )
    case 'owl':
      return (
        <g>
          <path d="M18 26L16 10l12 8zM46 26l2-16-12 8z" fill="#8b6b4e" />
          <ellipse cx="32" cy="35" rx="16" ry="15" fill="#a9825f" />
          <circle cx="25" cy="33" r="7.5" fill="#f7efe3" />
          <circle cx="39" cy="33" r="7.5" fill="#f7efe3" />
          <circle cx="25.5" cy="33.5" r="3.2" fill="#2b2b33" />
          <circle cx="38.5" cy="33.5" r="3.2" fill="#2b2b33" />
          <circle cx="26.5" cy="32.4" r="1" fill="#fff" />
          <circle cx="39.5" cy="32.4" r="1" fill="#fff" />
          <path d="M29.5 40l2.5 4 2.5-4z" fill="#f0a93b" />
        </g>
      )
    default: // astronaut
      return (
        <g>
          <circle cx="32" cy="34" r="17" fill="#e9eef6" stroke="#c6cfdd" strokeWidth="1.5" />
          <ellipse cx="32" cy="35" rx="12.5" ry="10.5" fill="#26334d" />
          <ellipse cx="27" cy="31" rx="4.5" ry="2.4" fill="#fff" opacity=".28" transform="rotate(-20 27 31)" />
          <circle cx="27.5" cy="36" r="1.9" fill="#bfe4ff" />
          <circle cx="36.5" cy="36" r="1.9" fill="#bfe4ff" />
          <path d="M28.5 41q3.5 2.5 7 0" fill="none" stroke="#bfe4ff" strokeWidth="1.4" strokeLinecap="round" />
          <rect x="29" y="14" width="6" height="3.5" rx="1.5" fill={c} />
        </g>
      )
  }
}

function Hair({ role }: { role: AgentRole }): JSX.Element {
  switch (role) {
    case 'helper': // ponytail
      return (
        <g fill="#6b3f2a">
          <path d="M18 30c0-11 7-17 14-17s14 6 14 17c-3-6-8-9-14-9s-11 3-14 9z" />
          <path d="M45 24c6 1 8 8 4 14-1-4-3-7-6-9z" />
        </g>
      )
    case 'scientist': // curly hair
      return (
        <g fill="#3b2a24">
          {[20, 26, 32, 38, 44].map((x, i) => (
            <circle key={x} cx={x} cy={i % 2 ? 17 : 19} r="6.5" />
          ))}
          <circle cx="18" cy="26" r="5" />
          <circle cx="46" cy="26" r="5" />
        </g>
      )
    case 'bioinfo': // bun
      return (
        <g fill="#1f1f29">
          <circle cx="32" cy="10" r="6" />
          <path d="M18 30c0-11 6-16 14-16s14 5 14 16c-3-6-8-8-14-8s-11 2-14 8z" />
        </g>
      )
    case 'researcher': // grey hair, short
      return (
        <g fill="#b9bcc7">
          <path d="M17 31c-1-12 6-18 15-18s16 6 15 18c-2-6-8-9-15-9s-13 3-15 9z" />
        </g>
      )
    case 'custom':
      return <g />
    default: // analyst: short hair
      return (
        <g fill="#2a2a35">
          <path d="M17 30c-1-12 6-17 15-17s16 5 15 17c-3-5-8-8-15-8s-12 3-15 8z" />
        </g>
      )
  }
}

function Extras({ role, c }: { role: AgentRole; c: string }): JSX.Element {
  switch (role) {
    case 'analyst': // round glasses and a chart badge
      return (
        <g>
          <g fill="none" stroke={INK} strokeWidth="1.6">
            <circle cx="26" cy="34" r="5" />
            <circle cx="38" cy="34" r="5" />
            <path d="M31 34h2" />
          </g>
          <g fill="#fff" opacity="0.92">
            <rect x="26" y="52" width="3" height="5" rx="0.8" />
            <rect x="31" y="49" width="3" height="8" rx="0.8" />
            <rect x="36" y="51" width="3" height="6" rx="0.8" />
          </g>
        </g>
      )
    case 'helper': // pencil behind the ear, small table badge
      return (
        <g>
          <rect x="43" y="27" width="3" height="12" rx="1" fill="#f0c04f" transform="rotate(18 44 33)" />
          <path d="M44.6 38.6l-1.2 3.2 2.6-1z" fill={INK} transform="rotate(18 44 33)" />
          <g fill="none" stroke="#fff" strokeWidth="1.3" opacity="0.92">
            <rect x="26" y="50" width="12" height="8" rx="1.5" />
            <path d="M26 54h12M32 50v8" />
          </g>
        </g>
      )
    case 'scientist': // goggles on the forehead, flask badge
      return (
        <g>
          <rect x="21" y="24" width="22" height="6" rx="3" fill={c} opacity="0.95" />
          <circle cx="27" cy="27" r="2.6" fill="#cfe6ff" />
          <circle cx="37" cy="27" r="2.6" fill="#cfe6ff" />
          <path d="M30 50h4v3l4 6a1.5 1.5 0 0 1-1.3 2.2H27.3A1.5 1.5 0 0 1 26 59l4-6z" fill="#fff" opacity="0.92" />
          <path d="M28.5 57h7" stroke={c} strokeWidth="1.6" />
        </g>
      )
    case 'bioinfo': // headphones and a DNA badge
      return (
        <g>
          <path d="M16 33c0-10 6-16 16-16s16 6 16 16" fill="none" stroke={INK} strokeWidth="2.2" />
          <rect x="13" y="31" width="5" height="9" rx="2.4" fill={c} />
          <rect x="46" y="31" width="5" height="9" rx="2.4" fill={c} />
          <g fill="none" stroke="#fff" strokeWidth="1.5" opacity="0.95">
            <path d="M28 49c8 2 0 6 8 8M36 49c-8 2 0 6-8 8" />
            <path d="M30 51h4M29 55h6" strokeWidth="1" />
          </g>
        </g>
      )
    case 'researcher': // round glasses, moustache, book badge
      return (
        <g>
          <g fill="none" stroke={INK} strokeWidth="1.6">
            <circle cx="26" cy="34" r="5.2" />
            <circle cx="38" cy="34" r="5.2" />
            <path d="M31.2 34h1.6" />
          </g>
          <path d="M26 43c3-2 5 0 6 0s3-2 6 0c-2 3-4 2-6 2s-4 1-6-2z" fill="#9a9db0" />
          <g fill="none" stroke="#fff" strokeWidth="1.4" opacity="0.95">
            <path d="M25 51h6a2 2 0 0 1 2 2v6a2 2 0 0 0-2-2h-6zM39 51h-6a2 2 0 0 0-2 2v6a2 2 0 0 1 2-2h6z" />
          </g>
        </g>
      )
    default: // custom: antenna and a spark
      return (
        <g>
          <path d="M32 14V8" stroke={INK} strokeWidth="2" />
          <circle cx="32" cy="7" r="2.6" fill={c} />
          <path d="M32 50l1.4 3.6 3.6 1.4-3.6 1.4L32 60l-1.4-3.6L27 55l3.6-1.4z" fill="#fff" opacity="0.95" />
        </g>
      )
  }
}

export function AgentAvatar({ role: roleIn, color, size = 44, state = 'idle', title, avatar }: { role: AgentRole; color: string; size?: number; state?: AvatarState; title?: string; avatar?: string }): JSX.Element {
  const col = AGENT_COLORS[color] ?? AGENT_COLORS.blue
  // Only a custom agent can choose how it looks; the other roles keep their own character.
  const pick = roleIn === 'custom' ? avatar ?? 'robot' : roleIn
  const creature = CREATURES.includes(pick) ? pick : null
  const wizard = pick === 'wizard'
  const role: AgentRole = HUMANS.includes(pick) ? (pick as AgentRole) : roleIn
  const robot = role === 'custom' && !creature && !wizard
  return (
    <svg className={`av ${state}`} width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={title ?? `${role} agent avatar`}>
      <circle cx="32" cy="32" r="31" fill={col.soft} />
      <clipPath id={`avclip-${role}`}>
        <circle cx="32" cy="32" r="31" />
      </clipPath>
      <g clipPath={`url(#avclip-${role})`}>
        <g className="av-body">
          {/* shoulders */}
          <path d="M8 66c0-12 10-18 24-18s24 6 24 18z" fill={col.main} />
          <path d="M26 48h12v5c0 3-12 3-12 0z" fill={robot ? '#aab2c2' : SKIN_SHADE} />
          {/* head */}
          {creature ? (
            <Creature id={creature} c={col.main} />
          ) : robot ? (
            <rect x="17" y="17" width="30" height="30" rx="9" fill="#d3d9e6" />
          ) : (
            <>
              <ellipse cx="32" cy="34" rx="14.5" ry="15.5" fill={SKIN} />
              <ellipse cx="17.8" cy="35" rx="2.2" ry="3" fill={SKIN_SHADE} />
              <ellipse cx="46.2" cy="35" rx="2.2" ry="3" fill={SKIN_SHADE} />
            </>
          )}
          {wizard && (
            <g>
              <path d="M20 44c2 12 22 12 24 0-4 3-8 4-12 4s-8-1-12-4z" fill="#f1f1f4" />
              <path d="M13 26q19-6 38 0-3 4-19 4t-19-4z" fill={col.main} />
              <path d="M21 27L33 3l9 24z" fill={col.main} />
              <path d="M33 11l1 2.4 2.4.3-1.8 1.7.5 2.5-2.1-1.2-2.1 1.2.5-2.5-1.8-1.7 2.4-.3z" fill="#ffe27a" />
            </g>
          )}
          {!creature && !wizard && <Hair role={role} />}
          {/* eyes and mouth */}
          {!(creature && OWN_EYES.includes(creature)) && (
            <>
              <g className="av-eyes" fill={INK}>
                <ellipse cx="26" cy="34.5" rx="1.8" ry="2.2" />
                <ellipse cx="38" cy="34.5" rx="1.8" ry="2.2" />
              </g>
              <path className="av-mouth" d={state === 'done' ? 'M27 41q5 5 10 0' : state === 'thinking' ? 'M29 42h6' : 'M28 41q4 3 8 0'} fill="none" stroke={INK} strokeWidth="1.6" strokeLinecap="round" />
            </>
          )}
          {!creature && !wizard && <Extras role={role} c={col.main} />}
        </g>
      </g>
      {state === 'thinking' && (
        <g className="av-dots" fill={col.main}>
          <circle cx="46" cy="12" r="2" />
          <circle cx="51" cy="8" r="2.6" />
          <circle cx="57" cy="5" r="3.2" />
        </g>
      )}
      {state === 'working' && (
        <g className="av-gear" fill="none" stroke={col.main} strokeWidth="2.2" strokeLinecap="round">
          <circle cx="52" cy="12" r="3.4" />
          <path d="M52 5.5v2M52 16.5v2M45.5 12h2M56.5 12h2M47.4 7.4l1.4 1.4M55.2 15.2l1.4 1.4M47.4 16.6l1.4-1.4M55.2 8.8l1.4-1.4" />
        </g>
      )}
      {state === 'done' && (
        <g className="av-done">
          <circle cx="52" cy="12" r="7.5" fill="#46c98b" />
          <path d="M48.5 12.2l2.5 2.5 4.6-5" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}
    </svg>
  )
}

/** What a custom agent can look like, in the order shown in the picker. */
export const AVATAR_CHOICES: { id: string; label: string }[] = [
  { id: 'robot', label: 'Robot' },
  { id: 'cat', label: 'Cat' },
  { id: 'fox', label: 'Fox' },
  { id: 'bear', label: 'Bear' },
  { id: 'owl', label: 'Owl' },
  { id: 'bunny', label: 'Bunny' },
  { id: 'astronaut', label: 'Astronaut' },
  { id: 'wizard', label: 'Wizard' },
  { id: 'analyst', label: 'Glasses' },
  { id: 'helper', label: 'Ponytail' },
  { id: 'scientist', label: 'Goggles' },
  { id: 'bioinfo', label: 'Headset' },
  { id: 'researcher', label: 'Professor' }
]
