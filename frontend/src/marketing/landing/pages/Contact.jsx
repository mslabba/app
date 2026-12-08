import { Fragment } from "react";
import { PageHero } from "../components/site/PageHero";
import { Phone } from "lucide-react";
import { SignUpButton } from "../components/site/SignUpButton";
import { Field, SubmitButton } from "../components/site/Field";
import useSeo from "../hooks/useSeo";
import { useState } from "react";
import axios from "axios";
import { API, PHONE, PHONE_TEL, formatApiError } from "../lib/api";
import { toast } from "sonner";
const EMPTY = {
  name: "",
  email: "",
  phone: "",
  subject: "",
  message: ""
};
function Contact() {
  useSeo('Contact PowerAuction | Talk to Our Auction Software Team', `Call ${PHONE} or send a message to the PowerAuction team about your league auction.`);
  const [form, setForm] = useState(EMPTY);
  const [loading, setLoading] = useState(false);
  const set = k => e => setForm({
    ...form,
    [k]: e.target.value
  });
  const submit = async e => {
    e.preventDefault();
    setLoading(true);
    try {
      // The real backend endpoint (POST /api/contact) takes
      // { name, email, mobile?, organization?, sport?, message } — it has
      // no phone/subject fields, so the subject is folded into the message
      // and the phone number is sent as mobile. Nothing is dropped.
      await axios.post(`${API}/contact`, {
        name: form.name,
        email: form.email,
        mobile: form.phone || undefined,
        message: form.subject ? `[${form.subject}] ${form.message}` : form.message
      });
      toast.success("Message sent. We'll get back to you soon.");
      setForm(EMPTY);
    } catch (err) {
      var _err$response, _err$response$data;
      toast.error(formatApiError((_err$response = err.response) === null || _err$response === void 0 ? void 0 : (_err$response$data = _err$response.data) === null || _err$response$data === void 0 ? void 0 : _err$response$data.detail));
    } finally {
      setLoading(false);
    }
  };
  return /*#__PURE__*/<Fragment>{/*#__PURE__*/<PageHero testId="contact-hero" eyebrow="Contact" lines={[{
      text: "Talk to the"
    }, {
      text: "auction desk.",
      className: "text-[var(--volt)]"
    }]} intro="Questions about your league, sport rules or LED setup? Call us or send a message." />}{/*#__PURE__*/<section className="mx-auto grid max-w-7xl gap-12 px-5 py-20 lg:grid-cols-[1fr_1.4fr] lg:px-8">{/*#__PURE__*/<div className="space-y-8">{/*#__PURE__*/<div>{/*#__PURE__*/<p className="font-mono-data text-xs uppercase tracking-[0.25em] text-slate-400">Phone</p>}{/*#__PURE__*/<a href={`tel:${PHONE_TEL}`} data-testid="contact-phone-link" className="mt-2 inline-flex items-center gap-3 font-display text-5xl font-black text-white hover:text-[var(--gold)]">{/*#__PURE__*/<Phone className="h-8 w-8 text-[var(--gold)]" />}{PHONE}</a>}</div>}{/*#__PURE__*/<div className="border border-white/10 bg-[#0D111A] p-6">{/*#__PURE__*/<p className="font-display text-2xl font-extrabold uppercase">Ready to go?</p>}{/*#__PURE__*/<p className="mt-2 text-sm text-slate-300">Skip the back-and-forth and sign up your league directly.</p>}{/*#__PURE__*/<div className="mt-5">{/*#__PURE__*/<SignUpButton testId="contact-signup-button" label="Sign Up" />}</div>}</div>}</div>}{/*#__PURE__*/<form data-testid="contact-form" onSubmit={submit} className="grid gap-5 sm:grid-cols-2">{/*#__PURE__*/<Field id="c-name" label="Name *" required={true} minLength={2} value={form.name} onChange={set("name")} data-testid="contact-name-input" />}{/*#__PURE__*/<Field id="c-email" label="Email *" type="email" required={true} value={form.email} onChange={set("email")} data-testid="contact-email-input" />}{/*#__PURE__*/<Field id="c-phone" label="Phone" type="tel" value={form.phone} onChange={set("phone")} data-testid="contact-phone-input" />}{/*#__PURE__*/<Field id="c-subject" label="Subject" value={form.subject} onChange={set("subject")} data-testid="contact-subject-input" />}{/*#__PURE__*/<Field id="c-msg" as="textarea" rows={5} label="Message *" required={true} minLength={5} value={form.message} onChange={set("message")} data-testid="contact-message-input" className="sm:col-span-2" />}{/*#__PURE__*/<div className="sm:col-span-2">{/*#__PURE__*/<SubmitButton loading={loading} label="Send Message" testId="contact-submit-button" />}</div>}</form>}</section>}</Fragment>;
}
export default Contact;
