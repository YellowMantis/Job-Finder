import { useState } from 'react'
import { ApiError, api } from '../api/client'
import type { Connection, ConnectionsAnswer, DetectAnswer, TestAnswer } from '../api/types'
import {
  draftOf, emptyDraft, fieldsOf, needsKey, suggestedName, type Draft, type LocalChoice, type Way,
} from '../logic/connections'
import { Dropdown } from './Dropdown'

type Props = {
  info: ConnectionsAnswer // for the list of services
  editing: Connection | null // null: adding a new one
  onSaved: (answer: ConnectionsAnswer) => void
  onCancel: () => void
  ways?: Way[] // which ways to offer (the setup offers Claude Code separately)
}

const WAYS: { way: Way; title: string; hint: string }[] = [
  { way: 'claude', title: 'Claude Code', hint: 'Uses your Claude plan. Reads postings most carefully.' },
  { way: 'service', title: 'An AI service with your key',
    hint: 'OpenAI, Gemini, Groq, OpenRouter… Some have free tiers. Pick a large model.' },
  { way: 'local', title: 'A model on this PC',
    hint: 'Ollama or LM Studio. Free and private, but small models score less accurately.' },
]

// Claude Code's models, largest first. Reading postings and quoting a CV is
// a fairly simple task, so a smaller model uses much less of your plan.
const CLAUDE_MODELS = [
  { model: '', label: "Claude Code's default" },
  { model: 'fable', label: 'Fable: the most capable, uses the most' },
  { model: 'opus', label: 'Opus: very careful, uses a lot' },
  { model: 'sonnet', label: 'Sonnet: careful, uses much less' },
  { model: 'haiku', label: 'Haiku: quickest, uses the least' },
]

// A line under the service: what it offers, and where to get a key.
const SERVICE_NOTES: Record<string, string> = {
  anthropic: 'Claude models, paid per use. Get a key at platform.claude.com.',
  openai: 'GPT models, paid per use. Get a key at platform.openai.com.',
  gemini: "Google's models. Has a free tier with daily limits (smaller models). " +
    'Get a key at aistudio.google.com.',
  groq: 'Open models such as Llama, very fast. Has a free tier with daily limits. ' +
    'Get a key at console.groq.com.',
  openrouter: "One key for many companies' models (GPT, Gemini, Claude, Llama…); a few are " +
    'free. Get a key at openrouter.ai.',
  mistral: "Mistral's models. Get a key at console.mistral.ai.",
  deepseek: "DeepSeek's models, at low prices. Get a key at platform.deepseek.com.",
  custom: 'Any service that speaks the OpenAI format: enter its address, ending in /v1.',
}

const errorText = (problem: unknown, fallback: string) =>
  problem instanceof ApiError ? problem.message : fallback

// Add (or change) one AI connection: choose how to reach the AI, choose a
// model from the service's own list, save it (which tests it first).
export function ConnectionForm(props: Props) {
  const { info, editing, onSaved, onCancel } = props
  const ways = WAYS.filter(({ way }) => (props.ways ?? ['claude', 'service', 'local']).includes(way))
  const [draft, setDraft] = useState<Draft>(
    editing ? draftOf(editing) : { ...emptyDraft, way: ways[0].way })
  const [key, setKey] = useState('') // '' when editing means "keep the saved key"
  const [models, setModels] = useState<string[] | null>(null) // the service's list, once loaded
  const [found, setFound] = useState<DetectAnswer | null>(null) // what "look on this PC" found
  const [test, setTest] = useState<TestAnswer | null>(null)
  const [busy, setBusy] = useState('') // what is being done right now, for the buttons
  const [error, setError] = useState('')

  // Named after its service and model. A saved one keeps its name until either changes.
  const named = suggestedName(draft, info.services)
  const finalName = editing && named === suggestedName(draftOf(editing), info.services)
    ? editing.name : named
  const fields = fieldsOf(draft, finalName)
  // Requests about this connection: the saved key is used unless a new one is typed.
  const target = { ...(editing ? { id: editing.id } : {}), fields, ...(key ? { key } : {}) }

  // Any change to what is chosen makes an earlier test result meaningless.
  function change(changes: Partial<Draft>) {
    setDraft((current) => ({ ...current, ...changes }))
    setTest(null)
    setError('')
  }

  async function run(what: string, action: () => Promise<void>) {
    setBusy(what)
    setError('')
    try {
      await action()
    } catch (problem) {
      setError(errorText(problem, 'That did not work.'))
    } finally {
      setBusy('')
    }
  }

  const lookFor = (what: 'claude' | 'local') =>
    run('look', async () => setFound(await api.detectLocal(what)))
  const loadModels = () => run('models', async () => {
    const { models } = await api.connectionModels(target)
    setModels(models)
    if (models.length && !models.includes(draft.model)) change({ model: models[0] })
  })
  // Saving tests the connection first (one tiny request), so you only keep one
  // that works. If the test fails, you see why, and can still save it anyway.
  const store = async () => onSaved(editing
    ? await api.updateConnection(editing.id, fields, key || undefined)
    : await api.addConnection(fields, key))
  const save = () => run('save', async () => {
    const result = await api.testConnection(target)
    setTest(result)
    if (result.ok) await store()
  })
  const saveAnyway = () => run('save', store)

  const missingKey = needsKey(draft, editing) && !key
  const missingModel = draft.way !== 'claude' &&
    !(draft.way === 'local' ? draft.local?.model : draft.model)

  return (
    <section className="connection-form">
      <h3>{editing ? `Change "${editing.name}"` : 'Add an AI connection'}</h3>

      <fieldset className="ways">
        <legend>How should the AI be reached?</legend>
        {ways.map(({ way, title, hint }) => (
          <label key={way} className={`way${draft.way === way ? ' chosen' : ''}`}>
            <input type="radio" name="way" checked={draft.way === way}
              onChange={() => change({ way })} />
            <span><strong>{title}</strong><span className="muted small">{hint}</span></span>
          </label>
        ))}
      </fieldset>

      {draft.way === 'claude' && (
        <div className="form-step">
          <button className="button secondary" onClick={() => lookFor('claude')} disabled={busy !== ''}>
            {busy === 'look' ? 'Looking…' : 'Check this PC for Claude Code'}
          </button>
          {found && (found.claude
            ? <span className="good">✓ Claude Code is installed. It also needs to be signed in
              to your Claude account: saving checks that.</span>
            : <span className="error-text">Not found. Install Claude Code and sign in first.</span>)}
          <p className="muted small">The check only looks for the program on this computer and
            sends nothing anywhere.</p>
          <div className="claude-model">Model{' '}
            <Dropdown value={draft.claudeModel} label="Model"
              options={CLAUDE_MODELS.map(({ model, label }) => ({ value: model, label }))}
              onChange={(claudeModel) => change({ claudeModel })} />
          </div>
          <p className="muted small">To compare, score a few jobs again with another model and
            see what each batch used in the scoring panel.</p>
        </div>
      )}

      {draft.way === 'service' && (
        <div className="form-step form-grid">
          <div className="form-field">Service
            <Dropdown value={draft.service} label="Service"
              options={[...Object.entries(info.services).filter(([id]) => id !== 'lmstudio')
                .map(([id, label]) => ({ value: id, label })),
              { value: 'custom', label: 'Another service (enter its address)' }]}
              onChange={(service) => {
                if (service === draft.service) return
                setModels(null)
                change({ service, model: '' })
              }} />
          </div>
          {SERVICE_NOTES[draft.service] &&
            <p className="muted small">{SERVICE_NOTES[draft.service]}</p>}
          {draft.service === 'custom' && (
            <label>Address
              <input type="url" placeholder="https://…/v1" value={draft.baseUrl}
                onChange={(event) => change({ baseUrl: event.target.value })} />
            </label>
          )}
          <label>API key
            <input type="password" autoComplete="off" value={key}
              placeholder={editing?.key_hint ? `saved (${editing.key_hint}); leave empty to keep it` : 'paste your key'}
              onChange={(event) => { setKey(event.target.value); setTest(null) }} />
          </label>
          <label>Model
            <span className="inline">
              {models && models.length > 0 ? (
                <Dropdown value={draft.model} label="Model"
                  options={models.map((model) => ({ value: model, label: model }))}
                  onChange={(model) => change({ model })} />
              ) : (
                <input placeholder="load the list, or type a name" value={draft.model}
                  onChange={(event) => change({ model: event.target.value })} />
              )}
              <button className="button secondary" onClick={loadModels}
                disabled={busy !== '' || missingKey}>
                {busy === 'models' ? 'Loading…' : 'Load models'}
              </button>
            </span>
          </label>
          <p className="muted small">Your key is kept in your computer's password safe and sent
            only to this service.</p>
        </div>
      )}

      {draft.way === 'local' && (
        <div className="form-step">
          <button className="button secondary" onClick={() => lookFor('local')} disabled={busy !== ''}>
            {busy === 'look' ? 'Looking…' : 'Look for Ollama and LM Studio on this PC'}
          </button>
          <p className="muted small">Checks only whether they are running on this computer;
            nothing is sent anywhere.</p>
          {found && <LocalModels found={found} chosen={draft.local}
            onChoose={(local) => change({ local })} />}
          {!found && draft.local && <p>Chosen: {suggestedName(draft, info.services)}</p>}
        </div>
      )}

      {error && <p className="message error">{error}</p>}
      {test && !test.ok && (
        <p className="message error">It didn't answer: {test.error}{' '}
          <button className="link-button" onClick={saveAnyway}>Save anyway</button></p>
      )}

      <div className="form-actions">
        <button className="button" onClick={save} disabled={busy !== '' || missingKey || missingModel}
          title="Checks it works first, with one tiny request (about 5,000 tokens for Claude Code)">
          {busy === 'save' ? 'Checking it works…' : editing ? 'Save changes' : 'Save and use it'}
        </button>
        <button className="button secondary" onClick={onCancel}>Cancel</button>
      </div>
    </section>
  )
}

// The models found on this PC, to pick one.
function LocalModels({ found, chosen, onChoose }: {
  found: DetectAnswer
  chosen: LocalChoice | null
  onChoose: (choice: LocalChoice) => void
}) {
  const choices: LocalChoice[] = [
    ...(found.ollama ?? []).map((model) => ({ runner: 'ollama' as const, model })),
    ...(found.lmstudio ?? []).map((model) => ({ runner: 'lmstudio' as const, model })),
  ]
  if (!choices.length) {
    return <p className="error-text">Neither Ollama nor LM Studio is running (or has a model).
      Start one, download a model in it, and look again.</p>
  }
  return (
    <div className="checkbox-list">
      {choices.map((choice) => (
        <label key={`${choice.runner}:${choice.model}`}>
          <input type="radio" name="local-model"
            checked={chosen?.runner === choice.runner && chosen.model === choice.model}
            onChange={() => onChoose(choice)} />
          {' '}{choice.runner === 'ollama' ? 'Ollama' : 'LM Studio'}: {choice.model}
        </label>
      ))}
    </div>
  )
}
