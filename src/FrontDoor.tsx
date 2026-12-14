import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  CirclePlay,
  Dices,
  LockKeyhole,
  Timer,
  UsersRound,
  Utensils,
  Zap,
} from "lucide-react";
import { SportShot } from "./SportShot";
import { sports, type Sport } from "./sports";
import type { BetPreset } from "./types";
import { marketPrices, quoteBuy } from "./market";
import "./front-door.css";

export function Brand() {
  return (
    <span className="wordmark">
      <img src="./favicon.svg" width="37" height="36" alt="" />
      SideBet
    </span>
  );
}

const instructions = [
  [
    "Get your group together",
    "Create an account and open the newest confirmation email. Invite a friend with your link, QR code or profile code. Once they accept your request, you can invite them to bets.",
  ],
  [
    "Set the rules",
    "Write a question, add possible outcomes and explain how you’ll decide the winner. Pick an opening wager and a backing limit. Set a lock time or lock manually once a friend joins.",
  ],
  [
    "Make your pick",
    "Choose how many credits to wager. The preview shows how many shares you’ll get. If your pick wins, each share returns one credit. Other shares return zero.",
  ],
  [
    "Follow the action",
    "Only your group’s trades change this bet’s prices. Buying raises the price of that pick. Selling lowers it. Add more or cash out some or all of your shares before the lock. Check the quote before you confirm.",
  ],
  [
    "Confirm the result",
    "Once trading locks, anyone who joined can propose the winner. Everyone who traded, even if they cashed out, must confirm. If someone disputes it, talk in the comments and propose a new result.",
  ],
  [
    "Settle up",
    "SideBet subtracts purchases from payouts and cash-outs and includes the host’s backing. The final IOUs show who owes whom. Settle outside the app, then send a note. Only the person owed can accept it and reduce the balance.",
  ],
];
const questions = [
  [
    "What does hosting cost?",
    "The host agrees to cover a limited number of credits to make instant cash-outs possible. A larger limit makes prices move more slowly. Your own wagers are separate. The host covers the difference if payouts exceed net wagers and keeps any surplus. You can cancel an open bet until a guest trades.",
  ],
  [
    "Can I see an example?",
    "If you buy 18 shares for 10 credits and your pick wins, you get 18 back and finish 8 ahead. If it loses, you’re down 10. Selling all 18 shares for 12 before the lock would instead secure a gain of 2. IOUs appear after everyone confirms.",
  ],
  [
    "Can I use real money?",
    "SideBet only tracks credits. There’s no deposit, withdrawal or cash value. Your group decides what settling up means.",
  ],
  [
    "Why do older bets look different?",
    "Existing fixed bets keep the same stake per person. Each losing stake is split among the winners. You can change your pick until the lock.",
  ],
  [
    "Who can see my information?",
    "Only the players invited to a bet can participate. To help with accounts and moderation, the site owner can review sign-in email addresses, account status, bet titles, hosts, player counts, activity and dispute reports. The admin dashboard doesn’t show passwords, private comments or payment notes.",
  ],
  [
    "How do I reset my password?",
    "Select Log in, then Forgot password? Enter your account email and open the newest reset link. Choose a new password and type it twice. Never share the link.",
  ],
  [
    "How do I delete my account?",
    "Finish any active bets and settle outstanding credits first. Open Profile, choose Delete account, enter your current password and type DELETE. Your login, profile details, friendships and comments are removed. Shared bet and settlement records remain under a deleted-player label.",
  ],
  [
    "What if my email link doesn’t work?",
    "Try logging in with the email and password you used to sign up. If you still need to verify, request a new link and open only the newest one. Check spam or junk. If you switched devices, open your friend’s invitation again once you’re signed in.",
  ],
];

const examples = [
  {
    icon: Timer,
    label: "Everyday",
    question: "Will Sam be late to brunch again?",
    group: "Sunday regulars",
  },
  {
    icon: Dices,
    label: "Game night",
    question: "Can we finish trivia in the top three?",
    group: "The usual suspects",
  },
  {
    icon: Utensils,
    label: "Family",
    question: "Will Dad burn the burgers this time?",
    group: "Backyard BBQ",
  },
];

function SamplePick({
  sport,
  onDemo,
}: {
  sport: Sport;
  onDemo: Props["onDemo"];
}) {
  const [pick, setPick] = useState<number | null>(null);
  const state = { quantities: [109.701692, 55.176952], subsidy: 100 };
  const prices = marketPrices(state);
  const quote =
    pick === null
      ? null
      : quoteBuy({ ...state, optionIndex: pick, budget: 10 });
  return (
    <section className="sample-pick" aria-label="Example bet">
      <div className="sample-copy">
        <div className="sample-meta">
          <span>
            <i /> Sample bet
          </span>
          <span>
            <UsersRound size={14} /> 4 friends
          </span>
        </div>
        <h2>{sport.question}</h2>
      </div>
      <div className="sample-sides">
        {["Yes", "No"].map((option, i) => (
          <button
            key={option}
            aria-pressed={pick === i}
            onClick={() => setPick(pick === i ? null : i)}
          >
            {option}
            <strong>{Math.round(prices[i] * 100)}%</strong>
          </button>
        ))}
      </div>
      {quote && pick !== null && (
        <div role="status" className="sample-return">
          10 credits could return{" "}
          {(Math.floor(quote.shares * 100) / 100).toFixed(2)}{" "}
          <button
            onClick={() =>
              onDemo({ title: sport.question, category: "Sports", pick })
            }
          >
            Try in demo <ArrowUpRight size={13} />
          </button>
        </div>
      )}
    </section>
  );
}

type Props = {
  sportIndex: number;
  changeSport: (step: number) => void;
  guide: boolean;
  signedIn: boolean;
  invited: boolean;
  error: string;
  signup: () => void;
  login: () => void;
  onDemo: (idea?: BetPreset) => void;
  navigate: (page: string) => void;
};
export default function FrontDoor({
  sportIndex,
  changeSport,
  guide,
  signedIn,
  invited,
  error,
  signup,
  login,
  onDemo,
  navigate,
}: Props) {
  useEffect(() => {
    if (window.scrollY) window.scrollTo(0, 0);
  }, [guide]);
  const sport = sports[sportIndex];
  const home = () => navigate("home");
  const how = () => navigate("how-it-works");
  return (
    <div className="public-site">
      <header className="public-nav">
        <div className="frame">
          <button onClick={home} aria-label="SideBet home">
            <Brand />
          </button>
          {!signedIn && (
            <nav>
              <button onClick={how}>How it works</button>
              <button onClick={() => onDemo()}>Try demo</button>
            </nav>
          )}
          <div>
            {signedIn ? (
              <button onClick={home}>
                Back to dashboard <ArrowRight size={16} />
              </button>
            ) : (
              <>
                <button onClick={login}>Log in</button>
                <button className="red-action" onClick={signup}>
                  Sign up
                </button>
              </>
            )}
          </div>
        </div>
      </header>
      {error && (
        <div role="alert" className="global-error frame">
          {error}
        </div>
      )}
      {invited && !signedIn && (
        <div className="invite-banner frame">
          <UsersRound size={18} />A friend invited you to SideBet. Sign up or
          log in to connect.
        </div>
      )}
      {guide ? (
        <main className="guide frame">
          <button onClick={home}>
            <ArrowLeft size={16} /> Back to {signedIn ? "dashboard" : "home"}
          </button>
          <h1>
            How it <em>works</em>
          </h1>
          <p>Pick a side with your friends. Keep score in credits.</p>
          <ol>
            {instructions.map(([title, copy]) => (
              <li key={title}>
                <h2>{title}</h2>
                <p>{copy}</p>
              </li>
            ))}
          </ol>
          <h2>Common questions</h2>
          {questions.map(([title, copy]) => (
            <details key={title}>
              <summary>
                {title}
                <ChevronDown size={18} />
              </summary>
              <p>{copy}</p>
            </details>
          ))}
          <div className="front-actions">
            <button className="red-action" onClick={signedIn ? home : signup}>
              {signedIn ? "Open dashboard" : "Create account"}
              <ArrowRight size={18} />
            </button>
            {!signedIn && (
              <button className="outline-action" onClick={() => onDemo()}>
                Try demo
              </button>
            )}
          </div>
        </main>
      ) : (
        <main>
          <section className="showdown">
            <div className="frame">
              <div className="pitch">
                <div className="kick">
                  <i />
                  Private bets with friends
                </div>
                <h1>
                  Your crew.
                  <br />
                  <em>Your odds.</em>
                </h1>
                <p>
                  Turn group chat debates into private bets. Pick a side, watch
                  the odds move, and track who owes whom.
                </p>
                <div className="front-actions">
                  <button className="red-action" onClick={signup}>
                    Create account <ArrowRight size={19} />
                  </button>
                  <button className="outline-action" onClick={how}>
                    <CirclePlay size={19} /> How it works
                  </button>
                </div>
                <div className="fine-print">
                  <LockKeyhole size={14} /> Credits only. No real money.
                </div>
              </div>
              <div className="sport-feature">
                <SportShot sport={sport} />
                <div
                  className="sport-controls"
                  role="group"
                  aria-label="Featured sports"
                >
                  <button
                    type="button"
                    aria-label="Previous sport"
                    onClick={() => changeSport(-1)}
                  >
                    <ArrowLeft size={18} />
                  </button>
                  <button
                    type="button"
                    aria-label="Next sport"
                    onClick={() => changeSport(1)}
                  >
                    <ArrowRight size={18} />
                  </button>
                  <span
                    className="sport-caption"
                    aria-live="polite"
                    aria-atomic="true"
                  >
                    <b>{String(sportIndex + 1).padStart(2, "0")}</b>
                    <span>/ {String(sports.length).padStart(2, "0")}</span>
                    <strong>{sport.label}</strong>
                  </span>
                </div>
                <SamplePick key={sport.id} sport={sport} onDemo={onDemo} />
              </div>
            </div>
          </section>
          <section className="ideas frame">
            <div>
              <h2>
                <Zap size={23} fill="currentColor" />
                Bet ideas
              </h2>
              <button onClick={() => onDemo()}>
                Explore demo <ArrowRight size={16} />
              </button>
            </div>
            <div className="ideas-grid">
              {examples.map(({ icon: Icon, label, question, group }) => (
                <button
                  key={question}
                  onClick={() => onDemo({ title: question, category: label })}
                >
                  <span>
                    <Icon size={18} />
                    {label}
                    <ArrowUpRight size={17} />
                  </span>
                  <strong>{question}</strong>
                  <small>
                    <UsersRound size={15} />
                    {group}
                  </small>
                </button>
              ))}
            </div>
          </section>
        </main>
      )}
      <footer className="frame">
        <Brand />
        <button onClick={guide ? home : how}>
          {guide ? "Back to home" : "How it works"}
          <ArrowUpRight size={15} />
        </button>
      </footer>
    </div>
  );
}
