import { motion, useReducedMotion } from 'framer-motion'
import { BlinkLogo } from './BlinkLogo'

function ProductCard() {
  return <div className="public-product-card" aria-label="A preview of the BlinkWeb photo sharing experience">
    <div className="public-product-top"><span /><span /><span /><small>BlinkWeb</small></div>
    <div className="public-product-photo"><span className="public-photo-tag">A photo for Maya</span><strong>See you in a moment.</strong><small>View once · 15 seconds</small></div>
    <div className="public-product-footer"><span>Ready to send</span><b>↗</b></div>
  </div>
}

const questions = [
  ['What is a Blink?', 'A Blink is a temporary photo link. You choose how long it can be viewed, then share the link with a friend.'],
  ['Does the recipient need an account?', 'No. A recipient can open a shared Blink in their browser without creating an account.'],
  ['How long do Stories stay up?', 'Stories are available to your friends for 24 hours. You can also delete one sooner if you change your mind.'],
  ['Can someone take a screenshot?', 'Temporary sharing controls availability, but it cannot prevent screenshots, screen recording, or external copies.'],
]

export function LandingPage() {
  const reduceMotion = useReducedMotion()

  return <div className="public-landing">
    <header className="public-header"><div className="public-container public-header-inner"><BlinkLogo /><nav className="public-nav" aria-label="Primary navigation"><a href="#how-it-works">How it works</a><a href="#features">Features</a><a href="#questions">Questions</a><a className="public-nav-sign-in" href="/auth">Sign in</a><a className="public-button public-button-small" href="/auth">Get started</a></nav><div className="public-mobile-actions"><a href="/auth">Sign in</a><a className="public-button public-button-small" href="/auth">Start</a></div></div></header>

    <main>
      <section className="public-hero public-container"><div className="public-hero-copy"><p className="public-overline">A quieter way to share photos</p><h1>Share the moment.<br /><span>Leave less behind.</span></h1><p className="public-lede">Take a picture, make it yours, and send it to a friend. BlinkWeb is for the photos that matter now, without asking them to last forever.</p><div className="public-hero-actions"><a className="public-button" href="/auth">Get started <span>↗</span></a><a className="public-underlink" href="#how-it-works">See how it works <span>↓</span></a></div></div><motion.div className="public-hero-art" initial={reduceMotion ? false : { opacity: 0, y: 14 }} animate={reduceMotion ? undefined : { opacity: 1, y: 0 }} transition={{ duration: .65 }}><div className="public-art-circle" /><ProductCard /><div className="public-art-note public-art-note-top"><b>Sent to Maya</b><span>just now</span></div><div className="public-art-note public-art-note-bottom"><b>15 seconds</b><span>your choice</span></div></motion.div></section>

      <section className="public-section" id="how-it-works"><div className="public-container"><div className="public-section-intro"><p className="public-overline">How it works</p><h2>It only takes<br /><span>a few seconds.</span></h2><p>There is no feed to keep up with and no audience to perform for. Just a simple path from taking a photo to sharing it.</p></div><div className="public-steps"><article><span>01</span><h3>Take or choose a photo</h3><p>Use your camera or pick a picture from your device.</p></article><article><span>02</span><h3>Give it your touch</h3><p>Add a caption, draw over it, and make it feel like yours.</p></article><article><span>03</span><h3>Send it where it belongs</h3><p>Post it for your friends or send it privately as a Blink.</p></article></div></div></section>

      <section className="public-section public-features" id="features"><div className="public-container"><div className="public-section-intro public-section-intro-wide"><p className="public-overline">The useful parts</p><h2>Made for sharing,<br /><span>not collecting.</span></h2></div><div className="public-feature-list"><article className="public-feature public-feature-dark"><div><span className="public-feature-number">01</span><h3>Photos that disappear when they should.</h3><p>Send a Blink link and choose the viewing time. It is a small bit of control for a very ordinary kind of sharing.</p></div><div className="public-blink-ticket"><span>FROM JORDAN</span><strong>A Blink is waiting</strong><small>Open in your browser →</small></div></article><article className="public-feature public-feature-teal"><div><span className="public-feature-number">02</span><h3>Stories for your circle.</h3><p>Share a photo with your friends for the day. See who posted, take a look, and move on when the day does.</p></div><div className="public-story-ticket"><div className="public-story-avatar" /><div><strong>Maya</strong><small>Shared a moment</small></div><b>24h</b></div></article><article className="public-feature public-feature-plain"><div><span className="public-feature-number">03</span><h3>Editing before sharing.</h3><p>Capture or upload a picture, add the finishing touch, then decide whether it belongs in a Story or with one friend.</p></div><div className="public-editor-ticket"><div>add a little<br /><em>you</em></div><span>caption · draw · send</span></div></article></div></div></section>

      <section className="public-section public-questions" id="questions"><div className="public-container public-questions-layout"><div className="public-section-intro"><p className="public-overline">Questions</p><h2>Before you<br /><span>get started.</span></h2></div><div className="public-question-list">{questions.map(([question, answer]) => <details key={question}><summary>{question}<span>+</span></summary><p>{answer}</p></details>)}</div></div></section>

      <section className="public-final"><div className="public-container public-final-inner"><div><p className="public-overline">Whenever you are ready</p><h2>Make the moment.<br /><span>Send it on.</span></h2><p>Start with a photo. The rest can stay simple.</p></div><a className="public-button public-button-light" href="/auth">Get started <span>↗</span></a></div></section>
    </main>

    <footer className="public-footer"><div className="public-container public-footer-inner"><BlinkLogo /><p>Share moments, not permanent copies.</p><div><a href="#how-it-works">How it works</a><a href="#features">Features</a><a href="#questions">Questions</a><a href="/auth">Sign in</a></div><small>© 2026 BlinkWeb</small></div></footer>
  </div>
}
