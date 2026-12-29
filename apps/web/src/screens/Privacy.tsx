import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'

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
          <p className="page-head__sub">Plain answers about what Faith Note keeps, who processes it, and how to remove it.</p>
        </div>
      </header>

      <div className="prose">
        <h2>What we keep</h2>
        <p>
          Your email and display name if you create an account. Your notes, saved verses, highlights,
          prayers, tasks, reading plans and reading activity. Messages you send through the contact
          form. Nothing else.
        </p>

        <h2>Where it lives</h2>
        <p>
          Everything is written to this device first (IndexedDB) so the app works offline. When you
          are signed in, changes sync to your private Faith Note account on Supabase, protected by
          row-level security so other users cannot read your rows. Downloads you make for offline use
          (Bible translations, cached chapters) stay on this device only.
        </p>

        <h2>AI and audio (Smart Notes, Faith AI)</h2>
        <p>
          AI features only run when you tap to use them and send requests through Faith Note’s own
          Cloudflare Worker, which holds the provider credentials — no AI keys are in the app.
        </p>
        <ul>
          <li>
            <strong>Listening:</strong> while you listen, audio is recorded in short chunks (about 12
            seconds) and each chunk is sent to Cloudflare Workers AI (Whisper) to be turned into text.
            Audio is not written to your device or storage, never saved to your account, and is not
            used to train models. Cloudflare states zero data retention for the Whisper and language
            models we use. Default listening does not keep a recording.
          </li>
          <li>
            <strong>Transcript text:</strong> the newest slice of transcript is sent to Cloudflare
            Workers AI (a language model) to suggest teachings, Scriptures, prayer and action points.
            Transcripts and notes are not written to our usage logs.
          </li>
          <li>
            <strong>Faith AI:</strong> the question you type and any Bible passage you reference are
            sent to the language model to produce an answer. Bible quotations in answers are checked
            against our Bible database before they are shown.
          </li>
          <li>
            <strong>Usage metadata:</strong> to enforce free daily limits we store, per account, the
            feature used, model name, amount used (audio seconds or request count), token counts and
            the time. We also keep a short-lived <em>hashed</em> form of your IP address (HMAC-SHA256,
            not the address itself) to limit abuse. None of this includes your audio, transcript,
            question or answer.
          </li>
          <li>
            <strong>Suggestions are yours to decide on:</strong> nothing the AI suggests is added to
            your notes unless you tap Add.
          </li>
        </ul>

        <h2>Who processes data for us</h2>
        <ul>
          <li><strong>Supabase</strong> — accounts, database and file storage (hosted in the EU, London region).</li>
          <li><strong>Cloudflare Workers AI</strong> — speech transcription and language model answers.</li>
          <li><strong>Netlify</strong> — serves the website.</li>
        </ul>
        <p>We do not sell data, show ads, or use analytics trackers.</p>

        <h2>AI accuracy</h2>
        <p>
          Faith AI is a study aid, not Scripture, not your church’s teaching and not pastoral
          counsel. Answers distinguish what the Bible says from interpretation, name the translation
          used, and mark references that could not be verified. Where Christians differ, it says so.
        </p>

        <h2>Your choices</h2>
        <ul>
          <li>Download all your data as a JSON backup from Settings.</li>
          <li>Delete individual notes, prayers, verses and highlights at any time.</li>
          <li>
            Sign out to remove your account’s data from this device (it stays in your account and
            comes back when you sign in again), or sign out to continue as a guest with everything
            on this device only.
          </li>
          <li>
            Delete your account and everything connected to it (notes, prayers, verses, highlights,
            plans, transcripts, suggestions, uploaded files and usage rows) from Settings → Account.
            Deletion is immediate and cannot be undone.
          </li>
        </ul>

        <h2>Children</h2>
        <p>Faith Note is a general-audience study tool and is not directed at children under 13.</p>

        <h2>Contact</h2>
        <p>
          Questions or corrections: <a href="mailto:faithnote.contact@gmail.com">faithnote.contact@gmail.com</a>.
        </p>

        <p className="dim small">Last updated: December 2026.</p>

        <p className="mt-24">
          <Link to="/settings" className="btn btn--secondary btn--sm">
            Back to settings
          </Link>
        </p>
      </div>
    </div>
  )
}
