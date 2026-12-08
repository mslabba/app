import { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import axios from 'axios';
import { toast } from 'sonner';
import { Mail, Lock, User, Phone, ArrowRight } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import useSeo from '@/marketing/landing/hooks/useSeo';
import { Field } from '@/marketing/landing/components/site/Field';
import {
  AuthLayout,
  AuthButton,
  AuthLoading,
} from '@/marketing/landing/components/site/Auth';
import Captcha from '@/components/Captcha';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

const RegisterPage = () => {
  const [formData, setFormData] = useState({
    email: '',
    password: '',
    display_name: '',
    mobile_number: '',
    role: 'event_organizer',
  });
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [captchaVerified, setCaptchaVerified] = useState(false);
  const [loading, setLoading] = useState(false);
  const captchaRef = useRef(null);
  const navigate = useNavigate();
  const { isAuthenticated, isSuperAdmin, isEventOrganizer, loading: authLoading } = useAuth();

  useSeo('Create Account — PowerAuction', 'Create your PowerAuction organizer account to run league player auctions.');

  useEffect(() => {
    if (!authLoading && isAuthenticated) {
      const dashboardRoute = isSuperAdmin || isEventOrganizer ? '/admin' : '/dashboard';
      navigate(dashboardRoute, { replace: true });
    }
  }, [isAuthenticated, isSuperAdmin, isEventOrganizer, authLoading, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!termsAccepted) {
      toast.error('Please accept the Terms of Service and Privacy Policy to continue.');
      return;
    }

    if (!captchaVerified) {
      toast.error('Please complete the security verification (CAPTCHA).');
      return;
    }

    setLoading(true);
    try {
      await axios.post(`${API}/auth/register`, formData);
      toast.success('Registration successful! Please login.');
      navigate('/login');
    } catch (error) {
      console.error('Registration error:', error);
      toast.error(error.response?.data?.detail || 'Failed to register');
      if (captchaRef.current) captchaRef.current.reset();
    } finally {
      setLoading(false);
    }
  };

  const handleChange = (field, value) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  if (authLoading) {
    return <AuthLoading />;
  }

  return (
    <AuthLayout
      testId="register-page"
      cardTestId="register-card"
      wide
      eyebrow="Register"
      title={[{ text: 'Create your' }, { text: 'account.', className: 'text-[var(--volt)]' }]}
      intro="Create your organizer account"
    >
      <form onSubmit={handleSubmit} className="grid gap-5">
        <Field
          id="display_name"
          label="Full name"
          type="text"
          icon={User}
          placeholder="Enter your full name"
          value={formData.display_name}
          onChange={(e) => handleChange('display_name', e.target.value)}
          required
          autoComplete="name"
        />

        <Field
          id="email"
          label="Email"
          type="email"
          icon={Mail}
          placeholder="you@league.com"
          value={formData.email}
          onChange={(e) => handleChange('email', e.target.value)}
          required
          autoComplete="email"
        />

        <Field
          id="mobile_number"
          label="Mobile number"
          type="tel"
          icon={Phone}
          placeholder="Enter your mobile number"
          value={formData.mobile_number}
          onChange={(e) => handleChange('mobile_number', e.target.value)}
          required
          autoComplete="tel"
        />

        <Field
          id="password"
          label="Password"
          type="password"
          icon={Lock}
          placeholder="Create a password"
          value={formData.password}
          onChange={(e) => handleChange('password', e.target.value)}
          required
          autoComplete="new-password"
        />

        <div>
          <Field
            id="role"
            label="Role"
            as="select"
            icon={User}
            value={formData.role}
            onChange={(e) => handleChange('role', e.target.value)}
          >
            <option value="event_organizer">Event Organizer</option>
          </Field>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            Event organizers can create and manage events, categories, sponsors, players, and control auctions.
          </p>
        </div>

        <div className="flex items-start gap-3">
          <input
            id="terms"
            type="checkbox"
            checked={termsAccepted}
            onChange={(e) => setTermsAccepted(e.target.checked)}
            className="mt-1 h-4 w-4 shrink-0 accent-[var(--gold)]"
          />
          <label htmlFor="terms" className="text-sm leading-relaxed text-slate-300">
            I agree to the{' '}
            <Link
              to="/terms-of-service"
              target="_blank"
              rel="noopener noreferrer"
              className="font-bold text-[var(--volt)] transition-colors hover:text-white"
            >
              Terms of Service
            </Link>{' '}
            and{' '}
            <Link
              to="/privacy-policy"
              target="_blank"
              rel="noopener noreferrer"
              className="font-bold text-[var(--volt)] transition-colors hover:text-white"
            >
              Privacy Policy
            </Link>
          </label>
        </div>

        <Captcha ref={captchaRef} onVerify={setCaptchaVerified} />

        <AuthButton loading={loading} loadingLabel="Creating account…" disabled={loading || !termsAccepted || !captchaVerified}>
          Create account
          <ArrowRight size={16} aria-hidden="true" />
        </AuthButton>
      </form>

      <p className="mt-6 text-center text-sm text-slate-300">
        Already have an account?{' '}
        <Link to="/login" className="font-bold text-[var(--volt)] transition-colors hover:text-white">
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
};

export default RegisterPage;
