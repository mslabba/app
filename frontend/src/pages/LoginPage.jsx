import { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { signInWithEmail, signInWithGoogle } from '@/lib/firebase';
import { toast } from 'sonner';
import { Mail, Lock, Chrome, ArrowRight } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import axios from 'axios';
import useSeo from '@/marketing/landing/hooks/useSeo';
import { Field } from '@/marketing/landing/components/site/Field';
import {
  AuthLayout,
  AuthButton,
  AuthSecondaryButton,
  AuthDivider,
  AuthLoading,
} from '@/marketing/landing/components/site/Auth';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

const LoginPage = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const navigate = useNavigate();
  const { isAuthenticated, isSuperAdmin, isEventOrganizer, loading: authLoading } = useAuth();

  useSeo('Login — PowerAuction', 'Sign in to PowerAuction to manage your league auction.');

  useEffect(() => {
    if (!authLoading && isAuthenticated) {
      const dashboardRoute = isSuperAdmin || isEventOrganizer ? '/admin' : '/dashboard';
      navigate(dashboardRoute, { replace: true });
    }
  }, [isAuthenticated, isSuperAdmin, isEventOrganizer, authLoading, navigate]);

  const handleEmailLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      await signInWithEmail(email, password);
      toast.success('Login successful!');
      navigate('/dashboard');
    } catch (error) {
      console.error('Login error:', error);
      toast.error(error.message || 'Failed to login');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setLoading(true);
    try {
      await signInWithGoogle();
      toast.success('Login successful!');
      navigate('/dashboard');
    } catch (error) {
      console.error('Google login error:', error);
      toast.error('Failed to login with Google');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e) => {
    e.preventDefault();
    if (!resetEmail) {
      toast.error('Please enter your email address');
      return;
    }

    setResetLoading(true);
    try {
      await axios.post(`${API}/auth/forgot-password`, null, {
        params: { email: resetEmail },
      });
      toast.success(`Password reset email sent! Check your inbox at ${resetEmail}`);
      setShowForgotPassword(false);
      setResetEmail('');
    } catch (error) {
      console.error('Password reset error:', error);
      if (error.response?.status === 404) {
        toast.error('No account found with this email address');
      } else if (error.code === 'auth/invalid-email') {
        toast.error('Invalid email address');
      } else {
        toast.error('Failed to send password reset email');
      }
    } finally {
      setResetLoading(false);
    }
  };

  if (authLoading) {
    return <AuthLoading />;
  }

  return (
    <>
      <AuthLayout
        testId="login-page"
        cardTestId="login-card"
        eyebrow="Log in"
        title={[{ text: 'Welcome' }, { text: 'back.', className: 'text-[var(--volt)]' }]}
        intro="Sign in to manage your auction"
      >
        <form onSubmit={handleEmailLogin} data-testid="login-form" className="grid gap-5">
          <Field
            id="email"
            label="Email"
            type="email"
            icon={Mail}
            placeholder="you@league.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
            data-testid="email-input"
          />

          <Field
            id="password"
            label="Password"
            type="password"
            icon={Lock}
            placeholder="Enter your password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="current-password"
            data-testid="password-input"
            labelAction={
              <button
                type="button"
                className="font-mono-data text-xs uppercase tracking-[0.2em] text-[var(--volt)] transition-colors hover:text-white"
                onClick={() => setShowForgotPassword(true)}
              >
                Forgot password?
              </button>
            }
          />

          <AuthButton loading={loading} loadingLabel="Signing in…" testId="login-submit-button">
            Sign In
            <ArrowRight size={16} aria-hidden="true" />
          </AuthButton>
        </form>

        <AuthDivider>Or continue with</AuthDivider>

        <AuthSecondaryButton
          onClick={handleGoogleLogin}
          disabled={loading}
          testId="google-login-button"
        >
          <Chrome size={18} aria-hidden="true" />
          Sign in with Google
        </AuthSecondaryButton>

        <p className="mt-6 text-center text-sm text-slate-300">
          Don&apos;t have an account?{' '}
          <Link to="/register" className="font-bold text-[var(--volt)] transition-colors hover:text-white">
            Create account
          </Link>
        </p>
      </AuthLayout>

      {showForgotPassword && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-password-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !resetLoading) {
              setShowForgotPassword(false);
              setResetEmail('');
            }
          }}
        >
          <div className="w-full max-w-md border border-white/10 bg-[#0D111A] p-6 sm:p-8">
            <h2
              id="reset-password-title"
              className="font-display text-4xl font-black uppercase italic leading-none"
            >
              Reset your password
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-300">
              Enter your email address and we&apos;ll send you a link to reset your password.
            </p>
            <form onSubmit={handleForgotPassword} className="mt-6 grid gap-5">
              <Field
                id="reset-email"
                label="Email"
                type="email"
                icon={Mail}
                placeholder="Enter your email"
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
                required
                autoFocus
                autoComplete="email"
              />
              <div className="flex gap-3">
                <button
                  type="button"
                  className="inline-flex h-12 flex-1 items-center justify-center border border-white/15 font-display text-base font-bold uppercase tracking-wider text-white transition-colors hover:border-[var(--volt)] hover:text-[var(--volt)] disabled:opacity-60"
                  onClick={() => {
                    setShowForgotPassword(false);
                    setResetEmail('');
                  }}
                  disabled={resetLoading}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="clip-tag inline-flex h-12 flex-1 items-center justify-center bg-[var(--gold)] font-display text-base font-extrabold uppercase tracking-wider text-[#07090E] transition-colors hover:bg-white disabled:opacity-60"
                  disabled={resetLoading}
                >
                  {resetLoading ? 'Sending…' : 'Send reset link'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
};

export default LoginPage;
