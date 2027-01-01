import type { Settings as SettingsT, ThemePref } from '@shared/types'
import { api } from '../api'
import logo from '../assets/logo.png'
import { IMonitor, IMoon, IPlug, IPuzzle, IShield, ISpark, ISun, IUser, IUsers } from '../components/Icons'

const THEMES: { id: ThemePref; label: string; Icon: (p: { size?: number }) => JSX.Element }[] = [
  { id: 'system', label: 'System', Icon: IMonitor },
  { id: 'light', label: 'Light', Icon: ISun },
  { id: 'dark', label: 'Dark', Icon: IMoon }
]

interface Props {
  settings: SettingsT
  setSettings: (s: SettingsT) => void
  goProviders: () => void
  goModels: () => void
  goAppearance: () => void
  goPrivacy: () => void
  goStatement: () => void
  goConnectors: () => void
}

export function SettingsView({ settings, setSettings, goProviders, goModels, goAppearance, goPrivacy, goStatement, goConnectors }: Props): JSX.Element {
  const theme = settings.theme ?? 'dark'
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Settings</h1>
          <p className="muted">Account, appearance and app preferences.</p>
        </div>
      </div>

      <h2>Account</h2>
      <div className="set-card account">
        <div className="avatar lg">
          <IUser size={20} />
        </div>
        <div className="grow">
          <div className="set-title">Local profile</div>
          <div className="muted small">
            You're using NeuroTabs Studio without an account. Everything stays on this computer.
          </div>
        </div>
        <button className="btn" disabled title="Coming soon">
          Sign in
        </button>
      </div>

      <div className="set-card team">
        <div className="team-icon">
          <IUsers size={20} />
        </div>
        <div className="grow">
          <div className="set-title">
            Teams <span className="soon">coming soon</span>
          </div>
          <div className="muted small">
            Sign in to create a team for your lab or hospital unit: share analyses and Table 1s, reuse model settings, and set one
            privacy policy for everyone. Your data will still stay on each member's computer; only what you choose to share is
            shared.
          </div>
          <div className="team-feats">
            <span>Shared analyses</span>
            <span>Team model providers</span>
            <span>Team privacy policy</span>
            <span>Roles & approvals</span>
          </div>
        </div>
        <button className="btn primary" disabled title="Coming soon">
          Create a team
        </button>
      </div>

      <h2>Appearance</h2>
      <div className="theme-grid">
        {THEMES.map(({ id, label, Icon }) => (
          <button
            key={id}
            className={`theme-opt ${theme === id ? 'on' : ''}`}
            onClick={async () => setSettings(await api.updateSettings({ theme: id }))}
          >
            <div className={`theme-preview ${id}`}>
              <div className="tp-side" />
              <div className="tp-main">
                <div className="tp-line w60" />
                <div className="tp-line w80" />
                <div className="tp-bubble" />
              </div>
            </div>
            <div className="theme-label">
              <Icon size={14} /> {label}
            </div>
          </button>
        ))}
      </div>
      <p className="muted small">System follows your Windows light or dark setting.</p>

      <div className="set-links appearance-link">
        <button className="set-link" onClick={goAppearance}>
          <ISpark size={16} />
          <span className="grow">
            <b>Fonts and text size</b>
            <span className="muted small"> Choose the font, the code font and how large text appears</span>
          </span>
        </button>
      </div>

      <h2>Models, connectors & privacy</h2>
      <div className="set-links">
        <button className="set-link" onClick={goProviders}>
          <IPlug size={16} />
          <span className="grow">
            <b>Providers</b>
            <span className="muted small"> Connect Ollama, Gemini, DeepSeek, Claude Code and more</span>
          </span>
        </button>
        <button className="set-link" onClick={goModels}>
          <ISpark size={16} />
          <span className="grow">
            <b>Models</b>
            <span className="muted small"> Choose which models appear in the model picker</span>
          </span>
        </button>
        <button className="set-link" onClick={goConnectors}>
          <IPuzzle size={16} />
          <span className="grow">
            <b>Connectors</b>
            <span className="muted small"> TabPFN, MedGemma and scGPT: specialist models the analyst can call</span>
          </span>
        </button>
        <button className="set-link" onClick={goStatement}>
          <IShield size={16} />
          <span className="grow">
            <b>Privacy statement</b>
            <span className="muted small"> What the app processes, what can leave your computer, and your controls</span>
          </span>
        </button>
        <button className="set-link" onClick={goPrivacy}>
          <IShield size={16} />
          <span className="grow">
            <b>Privacy & Python</b>
            <span className="muted small"> Privacy mode, audit log and the Python used for analysis</span>
          </span>
        </button>
      </div>

      <h2>About</h2>
      <div className="set-card">
        <img src={logo} className="about-logo" alt="" />
        <div className="grow">
          <div className="set-title">NeuroTabs Studio 0.1.0</div>
          <div className="muted small">
            Private, local-first data analyst for any table, specialised in health and biomedical data. The NeuroTabs tabular foundation model for biomedical data is in the research stage.
          </div>
        </div>
        <button className="btn ghost sm" onClick={() => api.openExternal('https://neurotabs.github.io/')}>
          neurotabs.github.io
        </button>
      </div>
    </div>
  )
}
