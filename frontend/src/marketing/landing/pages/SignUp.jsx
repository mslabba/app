import { motion } from "framer-motion";
import { Check } from "lucide-react";
import { Link } from "react-router-dom";
import { Eyebrow, MaskLines } from "../components/site/Reveal";
import { Phone } from "lucide-react";
import { Field, SubmitButton } from "../components/site/Field";
import { API, IMG, PHONE, PHONE_TEL, formatApiError } from "../lib/api";
import useSeo from "../hooks/useSeo";
import { useState } from "react";
import axios from "axios";
import { toast } from "sonner";
const SPORTS = ["Cricket", "Football", "Kabaddi", "Volleyball", "Badminton", "Other"];
const EMPTY = {
  name: "",
  email: "",
  phone: "",
  league_name: "",
  sport: "Cricket",
  teams: "",
  auction_date: "",
  message: ""
};
const Success = ({
  name
}) => /*#__PURE__*/<motion.div data-testid="signup-success" initial={{
  opacity: 0,
  y: 20
}} animate={{
  opacity: 1,
  y: 0
}} className="border border-[var(--lime)]/40 bg-[#0D111A] p-8">{/*#__PURE__*/<span className="grid h-14 w-14 place-items-center bg-[var(--lime)] text-[#07090E]">{/*#__PURE__*/<Check className="h-7 w-7" />}</span>}{/*#__PURE__*/<h2 className="mt-6 font-display text-5xl font-black uppercase italic leading-none">You're on the list, {/*#__PURE__*/<span data-ve-dynamic="true" style={{
      display: "contents"
    }}>{name.split(" ")[0]}</span>}.</h2>}{/*#__PURE__*/<p className="mt-4 text-slate-300">Our team will reach out shortly to set up your league. Need it sooner? Call {/*#__PURE__*/<a className="text-[var(--gold)] underline" href={`tel:${PHONE_TEL}`}>{PHONE}</a>}.</p>}{/*#__PURE__*/<Link to="/services" data-testid="signup-success-services-link" className="mt-6 inline-block font-display text-lg font-bold uppercase text-[var(--volt)]">See how organisers use it →</Link>}</motion.div>;
function SignUp() {
  useSeo("Sign Up | Start Your League Auction with PowerAuction", "Sign up to run your cricket, football or league player auction on PowerAuction.");
  const [form, setForm] = useState(EMPTY);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(null);
  const set = k => e => setForm({
    ...form,
    [k]: e.target.value
  });
  const submit = async e => {
    e.preventDefault();
    setLoading(true);
    try {
      // The design snapshot posted league signups to POST /api/leads on its
      // offline server. There is no /leads endpoint on the real backend, so
      // a signup is sent to the real lead endpoint instead — POST
      // /api/contact (the demo-request endpoint, which emails the admin).
      // Every field the form collects is carried over: league name as the
      // organisation, sport as-is, and teams/date folded into the message.
      // source: "signup" marks it as a league signup (not a plain contact
      // message) — the backend sends those an extra notification to
      // mslabba86@gmail.com on top of the admin one.
      const details = [
        `League signup: ${form.league_name}`,
        form.teams ? `Teams: ${form.teams}` : null,
        form.auction_date ? `Auction date: ${form.auction_date}` : null,
        form.message || null,
      ]
        .filter(Boolean)
        .join(' · ');
      await axios.post(`${API}/contact`, {
        name: form.name,
        email: form.email,
        mobile: form.phone || undefined,
        organization: form.league_name,
        sport: form.sport,
        message: details,
        source: "signup",
      });
      setDone(form.name);
      window.scrollTo({
        top: 0,
        behavior: "smooth"
      });
    } catch (err) {
      var _err$response, _err$response$data;
      toast.error(formatApiError((_err$response = err.response) === null || _err$response === void 0 ? void 0 : (_err$response$data = _err$response.data) === null || _err$response$data === void 0 ? void 0 : _err$response$data.detail));
    } finally {
      setLoading(false);
    }
  };
  return /*#__PURE__*/<section data-testid="signup-page" className="relative min-h-screen overflow-hidden pb-24 pt-32 lg:pt-40">{/*#__PURE__*/<img src={IMG.arena} alt="" className="absolute inset-0 h-full w-full object-cover opacity-15" />}{/*#__PURE__*/<div className="absolute inset-0 bg-gradient-to-b from-[#07090E]/70 to-[#07090E]" />}{/*#__PURE__*/<div className="relative mx-auto grid max-w-7xl gap-14 px-5 lg:grid-cols-[1fr_1.2fr] lg:px-8">{/*#__PURE__*/<div>{/*#__PURE__*/<Eyebrow color="text-[var(--gold)]">Sign up · Free to start</Eyebrow>}{/*#__PURE__*/<MaskLines testId="signup-title" className="mt-6 font-display text-6xl font-black uppercase italic leading-[0.86] sm:text-8xl" lines={[{
          text: "Put your"
        }, {
          text: "league on",
          className: "stroke-text"
        }, {
          text: "prime time.",
          className: "text-[var(--volt)]"
        }]} />}{/*#__PURE__*/<ul className="mt-10 space-y-3 text-slate-200">{["Player cards, live bidding & LED wall view", "Cricket, football, kabaddi and more", "Setup help from our team before auction day"].map(t => /*#__PURE__*/<li className="flex items-center gap-3">{/*#__PURE__*/<Check className="h-5 w-5 text-[var(--lime)]" />}{t}</li>)}</ul>}{/*#__PURE__*/<a href={`tel:${PHONE_TEL}`} data-testid="signup-call-link" className="mt-10 inline-flex items-center gap-2 font-mono-data text-sm text-slate-300 hover:text-[var(--gold)]">{/*#__PURE__*/<Phone className="h-4 w-4" />} Prefer to talk? {/*#__PURE__*/<span data-ve-dynamic="true" style={{
            display: "contents"
          }}>{PHONE}</span>}</a>}</div>}{done ? /*#__PURE__*/<Success name={done} /> : /*#__PURE__*/<form data-testid="signup-form" onSubmit={submit} className="grid gap-5 border border-white/10 bg-[#07090E]/80 p-6 backdrop-blur-xl sm:grid-cols-2 sm:p-8">{/*#__PURE__*/<Field id="su-name" label="Your name *" required={true} minLength={2} value={form.name} onChange={set("name")} data-testid="signup-name-input" />}{/*#__PURE__*/<Field id="su-email" label="Email *" type="email" required={true} value={form.email} onChange={set("email")} data-testid="signup-email-input" />}{/*#__PURE__*/<Field id="su-phone" label="Phone" type="tel" value={form.phone} onChange={set("phone")} data-testid="signup-phone-input" />}{/*#__PURE__*/<Field id="su-league" label="League / tournament *" required={true} minLength={2} value={form.league_name} onChange={set("league_name")} data-testid="signup-league-input" />}{/*#__PURE__*/<Field id="su-sport" as="select" label="Sport *" value={form.sport} onChange={set("sport")} data-testid="signup-sport-select">{SPORTS.map(s => /*#__PURE__*/<option>{s}</option>)}</Field>}{/*#__PURE__*/<Field id="su-teams" label="Number of teams" type="number" min={2} max={100} value={form.teams} onChange={set("teams")} data-testid="signup-teams-input" />}{/*#__PURE__*/<Field id="su-date" label="Auction date" type="date" value={form.auction_date} onChange={set("auction_date")} data-testid="signup-date-input" className="sm:col-span-2" />}{/*#__PURE__*/<Field id="su-msg" as="textarea" rows={3} label="Anything else?" value={form.message} onChange={set("message")} data-testid="signup-message-input" className="sm:col-span-2" />}{/*#__PURE__*/<div className="sm:col-span-2">{/*#__PURE__*/<SubmitButton loading={loading} label="Sign Up My League" testId="signup-submit-button" />}</div>}</form>}</div>}</section>;
}
export default SignUp;
