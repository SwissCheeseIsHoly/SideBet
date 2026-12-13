import { useEffect, useId, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  History,
  LockKeyhole,
} from "lucide-react";
import { CreditInput } from "./CreditInput";
import {
  fromShareUnits,
  marketPrices,
  quoteBuy,
  quoteSell,
  toShareUnits,
} from "./market";
import type { Bet, MarketAccount, MarketHolding, MarketTrade } from "./types";
import "./market-trading.css";

interface Props {
  bet: Bet;
  positions: MarketHolding[];
  accounts: MarketAccount[];
  trades: MarketTrade[];
  me: string;
  open: boolean;
  busy: boolean;
  onTrade: (payload: Record<string, unknown>) => Promise<boolean>;
}

const format = (n: number, digits = 2) =>
  n.toLocaleString(undefined, { maximumFractionDigits: digits });
const sharesText = (n: number) => format(n, n > 0 && n < 0.01 ? 6 : 2);
const signed = (n: number) => (n > 0 ? "+" : "") + format(n);
const percent = (price: number) =>
  price < 0.001
    ? "<0.1%"
    : price > 0.999
      ? ">99.9%"
      : format(price * 100, 1) + "%";
const cents = (n: number) => Math.round(n * 100);
const payout = (shares: number) => Math.floor(toShareUnits(shares) / 10_000);

function estimate(
  state: { quantities: number[]; subsidy: number; optionIndex: number },
  side: "buy" | "sell",
  value: string,
  ownedShares: number,
) {
  if (!value) return {};
  try {
    if (side === "buy") {
      if (!/^(?:\d+\.?\d{0,2}|\.\d{1,2})$/.test(value))
        throw new Error("Enter credits with up to two decimal places.");
      return { quote: quoteBuy({ ...state, budget: Number(value) }) };
    }
    if (!/^(?:\d+\.?\d{0,6}|\.\d{1,6})$/.test(value))
      throw new Error("Enter shares with up to six decimal places.");
    return {
      quote: quoteSell({ ...state, shares: Number(value), ownedShares }),
    };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Check your amount.",
    };
  }
}

export default function MarketTrading({
  bet,
  positions,
  accounts,
  trades,
  me,
  open,
  busy,
  onTrade,
}: Props) {
  const holdings = positions.filter((p) => p.bet_id === bet.id);
  const mine = holdings.filter((p) => p.user_id === me && p.shares > 0);
  const ledger = accounts.filter((a) => a.bet_id === bet.id);
  const history = trades
    .filter((t) => t.bet_id === bet.id && t.user_id === me)
    .sort(
      (a, b) =>
        (b.market_version ?? 0) - (a.market_version ?? 0) ||
        b.created_at.localeCompare(a.created_at),
    );
  const [optionIndex, setOption] = useState(() => mine[0]?.option_index ?? 0);
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [budget, setBudget] = useState("10");
  const [sale, setSale] = useState("");
  const [review, setReview] = useState<{
    version: number;
    request: string;
  } | null>(null);
  const amountId = useId();
  const version = bet.market_version ?? 0;
  const stale = !!review && review.version !== version;
  const confirming = !!review && !stale;
  const ownedShares =
    mine.find((p) => p.option_index === optionIndex)?.shares ?? 0;
  const buying = side === "buy";
  const account = ledger.find((a) => a.user_id === me);
  const spent = account?.net_spent ?? 0;
  const host = me === bet.creator_id;
  const selected = bet.options[optionIndex];

  useEffect(() => {
    if (!buying && !ownedShares && !busy) {
      setSide("buy");
      setSale("");
    }
  }, [buying, ownedShares, busy]);

  if (!bet.quantities || !bet.liquidity)
    return <p>Refresh to load this group’s prices.</p>;
  const state = {
    quantities: bet.quantities,
    subsidy: bet.liquidity,
    optionIndex,
  };
  const prices = marketPrices(state);
  const { quote, error } = estimate(
    state,
    side,
    buying ? budget : sale,
    ownedShares,
  );
  const priceAfter = quote?.pricesAfter[optionIndex];
  const amount = quote ? ("cost" in quote ? quote.cost : quote.proceeds) : 0;
  const afterUnits =
    toShareUnits(ownedShares) + (quote?.shareUnits ?? 0) * (buying ? 1 : -1);
  const cashout = ownedShares
    ? quoteSell({ ...state, shares: ownedShares, ownedShares }).proceeds
    : 0;
  const committed =
    history
      .filter((t) => t.option_index === optionIndex)
      .reduce(
        (sum, t) =>
          sum + (t.side === "buy" ? cents(t.amount) : -cents(t.amount)),
        0,
      ) / 100;

  // A host is both a trader and the opposite party to all traders combined.
  // Netting out the host's trade prevents displaying it as a second win.
  function netIfWins(index: number, held: number, netSpent: number) {
    if (!host) return (payout(held) - cents(netSpent)) / 100;
    const guestSpent = ledger
      .filter((a) => a.user_id !== me)
      .reduce((v, a) => v + cents(a.net_spent), 0);
    const guestPayout = holdings
      .filter((p) => p.user_id !== me && p.option_index === index)
      .reduce((v, p) => v + payout(p.shares), 0);
    return (guestSpent - guestPayout) / 100;
  }

  function changeSide(next: "buy" | "sell", index = optionIndex) {
    const held = mine.find((p) => p.option_index === index);
    setOption(index);
    setSide(next);
    setSale(String(held?.shares ?? ""));
    setReview(null);
  }

  const resolvedIndex = bet.outcome ? bet.options.indexOf(bet.outcome) : -1;
  const net = netIfWins(
    optionIndex,
    fromShareUnits(afterUnits),
    spent + amount * (buying ? 1 : -1),
  );
  const otherNets = bet.options.flatMap((_, index) =>
    index === optionIndex
      ? []
      : [
          netIfWins(
            index,
            mine.find((p) => p.option_index === index)?.shares ?? 0,
            spent + amount * (buying ? 1 : -1),
          ),
        ],
  );
  const worstOther = Math.min(...otherNets);
  const resultNet =
    resolvedIndex >= 0
      ? netIfWins(
          resolvedIndex,
          mine.find((p) => p.option_index === resolvedIndex)?.shares ?? 0,
          spent,
        )
      : 0;
  const projectedReturn = payout(fromShareUnits(afterUnits)) / 100;

  return (
    <section className="market-desk">
      <div className="market-caption">
        <h3>Group prices</h3>
        <span>
          <LockKeyhole size={13} /> Private to this bet
        </span>
      </div>
      <div className="market-picks" role="group" aria-label="Pick an outcome">
        {bet.options.map((name, i) => {
          const held = mine.find((p) => p.option_index === i)?.shares ?? 0;
          const count = holdings.filter(
            (p) => p.option_index === i && p.shares > 0,
          ).length;
          return (
            <button
              type="button"
              key={name}
              aria-pressed={i === optionIndex}
              disabled={busy || confirming}
              onClick={() => changeSide(!buying && held ? "sell" : "buy", i)}
            >
              <span>
                {name}
                {optionIndex === i && <CheckCircle2 size={15} />}
              </span>
              <strong>{percent(prices[i])}</strong>
              <small>
                {count} {count === 1 ? "player" : "players"}
                {held ? " · " + sharesText(held) + " yours" : ""}
              </small>
            </button>
          );
        })}
      </div>
      <div className="market-hint">
        Only trades in this group move prices. Each winning share returns 1
        credit. Other shares return 0.
      </div>
      {!!account && bet.status !== "cancelled" && (
        <div className="market-stats">
          <div>
            <span>{spent < 0 ? "Net credits out" : "Net credits in"}</span>
            <b>{format(Math.abs(spent))}</b>
          </div>
          <div>
            <span>Your {selected} shares</span>
            <b>{format(ownedShares, 6)}</b>
          </div>
          <div>
            <span>
              {open ? "Cash out " + selected : "Net if " + selected + " wins"}
            </span>
            <b>
              {open
                ? format(cashout) + " cr"
                : signed(netIfWins(optionIndex, ownedShares, spent)) + " cr"}
            </b>
          </div>
        </div>
      )}
      {open && (
        <form
          className="market-ticket"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!quote || busy || !open) return;
            if (!review || stale) {
              setReview({ version, request: crypto.randomUUID() });
              return;
            }
            const payload = {
              side,
              option_index: optionIndex,
              expected_version: review.version,
              request_id: review.request,
              ...(buying
                ? {
                    budget: Number(budget),
                    min_shares: fromShareUnits(
                      Math.max(1, quote.shareUnits - 1),
                    ),
                  }
                : { shares: Number(sale), min_proceeds: amount }),
            };
            if (await onTrade(payload)) {
              setReview(null);
              setSale("");
              setSide("buy");
            }
          }}
        >
          {!confirming ? (
            <>
              <div
                className="market-toggle"
                role="group"
                aria-label="Trade type"
              >
                <button
                  type="button"
                  aria-pressed={buying}
                  disabled={busy}
                  onClick={() => changeSide("buy")}
                >
                  {ownedShares ? "Buy more" : "Buy shares"}
                </button>
                <button
                  type="button"
                  aria-pressed={!buying}
                  disabled={busy || !mine.length}
                  onClick={() =>
                    changeSide(
                      "sell",
                      ownedShares ? optionIndex : mine[0].option_index,
                    )
                  }
                >
                  Cash out
                </button>
              </div>
              <label htmlFor={amountId}>
                {buying ? "Wager in credits" : "Shares to sell"} · {selected}
              </label>
              <div className="market-value">
                {buying ? (
                  <CreditInput
                    id={amountId}
                    value={budget}
                    required
                    disabled={busy}
                    onValueChange={(v) => {
                      setBudget(v);
                      setReview(null);
                    }}
                  />
                ) : (
                  <input
                    id={amountId}
                    type="text"
                    inputMode="decimal"
                    value={sale}
                    required
                    disabled={busy}
                    autoComplete="off"
                    onChange={(e) => {
                      setSale(e.target.value.replace(/^0+(?=\d)/, ""));
                      setReview(null);
                    }}
                  />
                )}
                {buying && ownedShares && committed > 0
                  ? [2, 3].map((mult) => (
                      <button
                        key={mult}
                        type="button"
                        disabled={busy || (mult - 1) * committed > 1_000_000}
                        onClick={() => {
                          setBudget(String((mult - 1) * committed));
                          setReview(null);
                        }}
                      >
                        {mult}×
                      </button>
                    ))
                  : buying
                    ? [10, 25].map((credit) => (
                        <button
                          key={credit}
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setBudget(String(credit));
                            setReview(null);
                          }}
                        >
                          {credit} cr
                        </button>
                      ))
                    : [0.5, 1].map((fraction) => (
                        <button
                          key={fraction}
                          type="button"
                          disabled={
                            busy || toShareUnits(ownedShares) * fraction < 1
                          }
                          onClick={() => {
                            setSale(
                              String(
                                fromShareUnits(
                                  Math.floor(
                                    toShareUnits(ownedShares) * fraction,
                                  ),
                                ),
                              ),
                            );
                            setReview(null);
                          }}
                        >
                          {fraction === 1 ? "All" : "Half"}
                        </button>
                      ))}
              </div>
              {buying && !!ownedShares && committed > 0 && (
                <div className="market-hint">
                  You have {format(committed)} credits on this side. Add{" "}
                  {format(committed)} to double or {format(committed * 2)} to
                  triple your wager.
                </div>
              )}
              {stale && (
                <div className="market-notice" role="alert">
                  Someone traded. Review the updated quote before confirming.
                </div>
              )}
              {error && (
                <div className="market-notice" role="alert">
                  {error}
                </div>
              )}
            </>
          ) : (
            <strong className="market-review" role="status">
              Review your {buying ? "wager" : "cash-out"} · {selected}
            </strong>
          )}
          {quote && (
            <div className="market-quote" aria-live="polite">
              <div>
                <span>
                  {buying ? "Estimated shares to buy" : "Shares to sell"}
                </span>
                <b>{format(quote.shares, 6)}</b>
              </div>
              <div>
                <span>Group price</span>
                <b>
                  {percent(prices[optionIndex])} <ArrowRight size={12} />{" "}
                  {percent(priceAfter!)}
                </b>
              </div>
              {buying && (
                <div>
                  <span>Share payout if {selected} wins</span>
                  <b>{format(projectedReturn)} cr</b>
                </div>
              )}
              <div>
                <span>
                  {host ? "Host net" : "Your net"} if {selected} wins
                </span>
                <b>{signed(net)} cr</b>
              </div>
              <div>
                <span>
                  {bet.options.length === 2
                    ? "Your net if " + bet.options[1 - optionIndex] + " wins"
                    : "Lowest net if another pick wins"}
                </span>
                <b>{signed(worstOther)} cr</b>
              </div>
              <div>
                <span>{buying ? "You spend" : "Cash-out credit"}</span>
                <b>{format(amount)} cr</b>
              </div>
            </div>
          )}
          {!buying && quote && !amount && (
            <div className="market-notice">
              This sale returns 0 credits. You’ll give up the selected shares.
            </div>
          )}
          {host && (
            <div className="market-hint">
              You back up to {format(bet.liquidity)} credits in addition to your
              wagers. As host, your trades move prices. Your net equals the
              opposite of all your guests’ combined results.
            </div>
          )}
          {confirming && (
            <div className="market-hint">
              {buying
                ? "You can sell shares until the bet locks."
                : "This locks in your sale now."}{" "}
              Everyone who traded confirms the result before IOUs appear.
            </div>
          )}
          <div className="market-actions">
            {confirming && (
              <button
                disabled={busy}
                type="button"
                onClick={() => setReview(null)}
              >
                Edit
              </button>
            )}
            <button
              className="market-submit"
              disabled={busy || !quote}
              type="submit"
            >
              {busy
                ? "Saving…"
                : (confirming ? "Confirm " : "Review ") +
                  (buying ? "wager" : "cash-out") +
                  (quote ? " · " + format(amount) + " cr" : "")}
              <ArrowRight size={16} />
            </button>
          </div>
        </form>
      )}
      {!open && account && resolvedIndex >= 0 && (
        <div className="market-result">
          {bet.status === "resolved" ? "Final net" : "If confirmed"}
          {host ? " including backing" : ""}
          <strong>{signed(resultNet)} cr</strong>
        </div>
      )}
      {!!history.length && (
        <details className="market-history">
          <summary>
            <History size={15} /> Your trades ({history.length}){" "}
            <ChevronRight size={15} />
          </summary>
          {history.map((trade) => (
            <div key={trade.id}>
              <span>
                {trade.side === "buy" ? "Bought" : "Sold"}{" "}
                {format(trade.shares, 6)} · {bet.options[trade.option_index]}
              </span>
              <b>
                {trade.side === "buy" ? "−" : "+"}
                {format(trade.amount)} cr
              </b>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
