import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { useNavigate } from 'react-router-dom'

export function Privacy() {
  const navigate = useNavigate()
  return (
    <div className="screen">
      <div className="topbar">
        <button type="button" className="btn btn--icon" aria-label="Back" onClick={() => navigate(-1)}>
          <ArrowLeft size={20} />
        </button>
        <span className="topbar__title">More</span>
        <span style={{ width: 44 }} />
      </div>

      <header className="page-head">
        <div>
          <h1>Privacy</h1>
          <p className="page-head__sub">Plain answers about what Faith Note keeps.</p>
        </div>
      </header>

      <div className="prose">
        <h2>What we keep</h2>
        <p>
          Your email and display name if you sign in. Your notes, saved verses, highlights, prayers
          and reading progress. Messages you send to the Faith Note team.
        </p>

        <h2>Where it lives</h2>
        <p>
          In this preview, everything stays in this browser on this device — nothing is uploaded. In
          the full app, data lives on your device and in your private Supabase account, protected by
          row-level security so other users cannot read it.
        </p>

        <h2>AI and audio</h2>
        <p>
          Smart Notes sends short audio chunks to the AI provider only while listening is on, to
          produce the transcript. Audio is discarded after each chunk unless you turn on “Save audio
          after transcription”. Transcript text is sent for analysis; it is not written to usage logs.
          AI features never run without your action, and nothing the AI suggests is added to your
          notes unless you tap Add.
        </p>

        <h2>AI accuracy</h2>
        <p>
          Faith AI is a study aid, not Scripture and not your church’s teaching. Answers distinguish
          what the Bible says from interpretation, name the translation used, and verify references
          against a Bible database before showing them.
        </p>

        <h2>Your choices</h2>
        <ul>
          <li>Download your data as JSON from Settings.</li>
          <li>Delete notes, prayers, verses and highlights at any time.</li>
          <li>Delete your account and its data from Settings once accounts are connected.</li>
        </ul>

        <h2>Contact</h2>
        <p>
          Questions or corrections: <a href="mailto:faithnote.contact@gmail.com">faithnote.contact@gmail.com</a>.
        </p>

        <p className="mt-24">
          <Link to="/settings" className="btn btn--secondary btn--sm">
            Back to settings
          </Link>
        </p>
      </div>
    </div>
  )
}
