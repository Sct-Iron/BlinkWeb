import { motion, useReducedMotion } from 'framer-motion'
import { BlinkLogo } from './BlinkLogo'

const steps = [
  ['01', 'Take or choose a photo', 'Use your camera or pick a picture from your device.'],
  ['02', 'Give it your touch', 'Add a caption, draw over it, and make it feel like yours.'],
  ['03', 'Send it where it belongs', 'Post it for your friends or send it privately as a Blink.'],
]

const questions = [
  ['What is a Blink?', 'A Blink is a temporary photo link. You choose how long it can be viewed, then share the link with a friend.'],
  ['Does the recipient need an account?', 'Yes. A recipient can open a shared Blink in their browser without creating an account.'],
  ['How long do Stories stay up?', 'Stories are available to your friends for 24 hours. You can also delete one sooner if you change your mind.'],
  ['Can someone take a screenshot?', 'Temporary sharing controls availability, but it cannot prevent screenshots, screen recording, or external copies. This is because of web browser limitations in blocking these actions.'],
  ['Can you text on BlinkWeb?', 'BlinkWeb is designed for sharing photos, not messaging. Although, Full messaging features and video sharing is expected to be added in the future.'],
]

const Star = ({ className, reduceMotion }: { className: string; reduceMotion: boolean }) => (
  <motion.svg
    className={className}
    viewBox="0 0 100 100"
    aria-hidden="true"
    animate={reduceMotion ? undefined : { rotate: 360 }}
    transition={reduceMotion ? undefined : { duration: 24, repeat: Infinity, ease: 'linear' }}
  >
    <path d="M50 0L61 39L100 50L61 61L50 100L39 61L0 50L39 39Z" />
  </motion.svg>
)

function reveal(reduceMotion: boolean, delay = 0) {
  if (reduceMotion) return {}
  return {
    initial: { opacity: 0, y: 28 },
    whileInView: { opacity: 1, y: 0 },
    viewport: { once: true, amount: 0.15 },
    transition: { duration: 0.55, delay, ease: [0.2, 1, 0.3, 1] as const },
  }
}

export function LandingPage() {
  const reduceMotion = useReducedMotion() ?? false

  return (
    <motion.div className="lp" initial={reduceMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.35 }}>
      <header className="lp-header">
        <motion.div className="lp-badge" initial={reduceMotion ? false : { x: -50, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ duration: 0.5, delay: 0.15 }}><BlinkLogo /></motion.div>
        <nav className="lp-nav" aria-label="Primary navigation">
          <a href="#how-it-works">How it works</a>
          <a href="#features">Features</a>
          <a href="#questions">Questions</a>
          <a href="/auth">Sign in</a>
        </nav>
        <a className="lp-btn lp-btn-small" href="/auth"><span>Get started</span></a>
      </header>

      <main>
        <section className="lp-hero">
          <motion.div className="lp-dots" aria-hidden="true" animate={reduceMotion ? undefined : { backgroundPosition: ['0 0', '140px 70px'] }} transition={reduceMotion ? undefined : { duration: 16, repeat: Infinity, ease: 'linear' }} />
          <motion.div className="lp-slab" aria-hidden="true" initial={reduceMotion ? false : { x: '105%' }} animate={{ x: 0 }} transition={{ duration: 0.8, ease: [0.2, 0.9, 0.2, 1] }} />
          <div className="lp-hero-inner">
            <div className="lp-hero-copy">
              <motion.p className="lp-tag" initial={reduceMotion ? false : { x: -50, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ duration: 0.5, delay: 0.2 }}>A quieter way to share photos</motion.p>
              <h1>
                <motion.span className="lp-line" initial={reduceMotion ? false : { x: -90, opacity: 0, skewX: -18 }} animate={{ x: 0, opacity: 1, skewX: -8 }} transition={{ duration: 0.55, ease: [0.2, 1, 0.3, 1] }}>Share the moment.</motion.span>
                <motion.span className="lp-line lp-line-2" initial={reduceMotion ? false : { x: -90, opacity: 0, skewX: -18 }} animate={{ x: 0, opacity: 1, skewX: -8 }} transition={{ duration: 0.55, delay: 0.1, ease: [0.2, 1, 0.3, 1] }}></motion.span>
              </h1>
              <motion.p className="lp-lede" initial={reduceMotion ? false : { y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.5, delay: 0.35 }}>Take a picture, make it yours, and send it to a friend. BlinkWeb is for the photos that matter now, without asking them to last forever.</motion.p>
              <motion.div className="lp-actions" initial={reduceMotion ? false : { y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.5, delay: 0.45 }}>
                <a className="lp-btn" href="/auth"><span>Get started &rarr;</span></a>
                <a className="lp-underlink" href="#how-it-works">See how it works <span aria-hidden="true">&darr;</span></a>
              </motion.div>
            </div>
            <motion.div
              className="lp-lifecycle"
              initial={reduceMotion ? false : { opacity: 0, x: 60, rotate: 3 }}
              animate={{ opacity: 1, x: 0, rotate: 0 }}
              transition={{
                duration: 0.7,
                delay: 0.25,
                ease: [0.2, 1.3, 0.4, 1],
              }}
            >
              <div className="lp-lifecycle-card">
                <div className="lp-lifecycle-head">
                  <span>BLINK STATUS</span>
                  <b className="lp-lifecycle-live"><i /> LIVE</b>
                </div>

                <div className="lp-lifecycle-photo">
                  <span className="lp-lifecycle-word" aria-hidden="true">BLINK</span>
                  <span className="lp-lifecycle-sun" />
                  <span className="lp-lifecycle-hill lp-lifecycle-hill-a" />
                  <span className="lp-lifecycle-hill lp-lifecycle-hill-b" />
                  <span className="lp-lifecycle-photo-copy">
                    <small>FOR MAYA</small>
                    <strong>See you<br />in a moment.</strong>
                  </span>
                </div>

                <div className="lp-lifecycle-status">
                  <span>Sent just now</span>
                  <b>10 sec view</b>
                </div>
              </div>

              <motion.div
                className="lp-lifecycle-note"
                aria-hidden="true"
                initial={reduceMotion ? false : { opacity: 0, y: -12, rotate: 8 }}
                animate={{ opacity: 1, y: [0, -5, 0], rotate: 4 }}
                transition={reduceMotion ? undefined : {
                  opacity: { duration: 0.35, delay: 0.8 },
                  y: { duration: 4, repeat: Infinity, ease: 'easeInOut', delay: 1.1 },
                  rotate: { duration: 0.45, delay: 0.8 },
                }}
              >
                <span>VIEW ONCE</span>
                <b>10s</b>
              </motion.div>

              <div className="lp-lifecycle-track" aria-label="Blink lifecycle">
                <motion.span
                  className="lp-lifecycle-progress"
                  aria-hidden="true"
                  initial={reduceMotion ? false : { scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{
                    duration: 1.1,
                    delay: reduceMotion ? 0 : 0.75,
                    ease: 'easeOut',
                  }}
                />

                {['Captured', 'Sent', 'Viewed', 'Gone'].map((stage, index) => (
                  <motion.div
                    key={stage}
                    className="lp-lifecycle-step"
                    initial={reduceMotion ? false : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: reduceMotion ? 0 : 0.65 + index * 0.12 }}
                  >
                    <span className="lp-lifecycle-dot" />
                    <small>{stage}</small>
                  </motion.div>
                ))}
              </div>
            </motion.div>
          </div>
        </section>

        <section className="lp-section lp-steps" id="how-it-works">
          <div className="lp-wrap">
            <motion.p className="lp-kicker" {...reveal(reduceMotion)}>How it works</motion.p>
            <motion.h2 className="lp-h2" {...reveal(reduceMotion, 0.05)}>It only takes <span>a few seconds.</span></motion.h2>
            <motion.p className="lp-sub" {...reveal(reduceMotion, 0.1)}>There is no feed to keep up with and no audience to perform for. Just a simple path from taking a photo to sharing it.</motion.p>
            <div className="lp-step-list">
              {steps.map(([n, title, text], i) => (
                <motion.article className="lp-step" key={n} {...reveal(reduceMotion, i * 0.12)}>
                  <span className="lp-num" aria-hidden="true">{n}</span>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </motion.article>
              ))}
            </div>
          </div>
        </section>

        <section className="lp-section lp-features" id="features">
          <div className="lp-wrap">
            <motion.p className="lp-kicker" {...reveal(reduceMotion)}>The useful parts</motion.p>
            <motion.h2 className="lp-h2" {...reveal(reduceMotion, 0.05)}>Made for sharing, <span>not collecting.</span></motion.h2>
            <div className="lp-feature-grid">
              <motion.article className="lp-feature lp-feature-dark" {...reveal(reduceMotion)}>
                <div><span className="lp-fnum">01</span><h3>Photos that disappear when they should.</h3><p>Send a Blink link and choose the viewing time. It is a small bit of control for a very ordinary kind of sharing.</p></div>
                <div className="lp-ticket" aria-hidden="true"><span>FROM JORDAN</span><strong>A Blink is waiting</strong><small>Open in your browser &rarr;</small></div>
              </motion.article>
              <motion.article className="lp-feature lp-feature-teal" {...reveal(reduceMotion, 0.12)}>
                <div><span className="lp-fnum">02</span><h3>Stories for your circle.</h3><p>Share a photo with your friends for the day. See who posted, take a look, and move on when the day does.</p></div>
                <div className="lp-ticket lp-ticket-row" aria-hidden="true"><i className="lp-avatar" /><div><strong>Maya</strong><small>Shared a moment</small></div><b>24h</b></div>
              </motion.article>
              <motion.article className="lp-feature lp-feature-wide" {...reveal(reduceMotion, 0.24)}>
                <div><span className="lp-fnum">03</span><h3>Editing before sharing.</h3><p>Capture or upload a picture, add the finishing touch, then decide whether it belongs in a Story or with one friend.</p></div>
                <div className="lp-ticket lp-ticket-edit" aria-hidden="true"><div>add a little<br /><em>you</em></div><span>Caption &middot; Draw &middot; Send</span></div>
              </motion.article>
            </div>
          </div>
        </section>

        <section className="lp-section lp-faq" id="questions">
          <div className="lp-wrap lp-faq-layout">
            <div>
              <motion.p className="lp-kicker" {...reveal(reduceMotion)}>Questions</motion.p>
              <motion.h2 className="lp-h2" {...reveal(reduceMotion, 0.05)}>Before you <span>get started.</span></motion.h2>
            </div>
            <motion.div className="lp-q-list" {...reveal(reduceMotion)}>
              {questions.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
            </motion.div>
          </div>
        </section>

        <section className="lp-final">
          <Star className="lp-star lp-star-final" reduceMotion={reduceMotion} />
          <div className="lp-wrap lp-final-inner">
            <motion.div {...reveal(reduceMotion)}>
              <p className="lp-kicker lp-kicker-light">Whenever you are ready</p>
              <h2 className="lp-final-title">Make the moment.<br />Send it on.</h2>
            </motion.div>
            <motion.a className="lp-btn lp-btn-light" href="/auth" {...reveal(reduceMotion, 0.12)}><span>Get started &rarr;</span></motion.a>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-wrap lp-footer-inner">
          <div className="lp-badge lp-badge-static"><BlinkLogo /></div>
          <div className="lp-footer-links"><a href="#how-it-works">How it works</a><a href="#features">Features</a><a href="#questions">Questions</a><a href="/auth">Sign in</a></div>
          <small>&copy; 2026 BlinkWeb</small>
        </div>
      </footer>
    </motion.div>
  )
}
import '../../styles/landing.css'
