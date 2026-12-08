import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { Lock, CheckCircle } from 'lucide-react';
import { toast } from 'sonner';
import useSeo from '@/marketing/landing/hooks/useSeo';
import { Field } from '@/marketing/landing/components/site/Field';
import { AuthLayout, AuthButton } from '@/marketing/landing/components/site/Auth';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

const ResetPasswordPage = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get('token');

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);

  useSeo('Reset Password — PowerAuction', 'Set a new password for your PowerAuction account.');

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (password.length < 6) {
      toast.error('Password must be at least 6 characters long');
      return;
    }

    if (password !== confirmPassword) {
      toast.error('Passwords do not match');
      return;
    }

    if (!token) {
      toast.error('Invalid reset link');
      return;
    }

    setLoading(true);

    try {
      await axios.post(`${API}/auth/reset-password`, null, {
        params: {
          token: token,
          new_password: password
        }
      });

      setSuccess(true);
      toast.success('Password reset successfully!');

      // Redirect to login after 3 seconds
      setTimeout(() => {
        navigate('/login');
      }, 3000);
    } catch (error) {
      console.error('Password reset error:', error);
      if (error.response?.status === 400) {
        toast.error('Invalid or expired reset link. Please request a new one.');
      } else {
        toast.error('Failed to reset password. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  if (!token) {
    return (
      <AuthLayout
        testId="reset-password-page"
        eyebrow="Reset password"
        title={[{ text: 'Reset your' }, { text: 'password.', className: 'text-[var(--volt)]' }]}
        intro="Enter your new password below"
      >
        <div className="flex flex-col items-center text-center">
          <Lock className="h-16 w-16 text-[var(--crimson)]" aria-hidden="true" />
          <h2 className="mt-6 font-display text-4xl font-black uppercase italic leading-none">
            Invalid Reset Link
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-300">
            This password reset link is invalid or expired.
          </p>
          <div className="mt-8 w-full">
            <AuthButton type="button" onClick={() => navigate('/login')}>
              Back to Login
            </AuthButton>
          </div>
        </div>
      </AuthLayout>
    );
  }

  if (success) {
    return (
      <AuthLayout
        testId="reset-password-page"
        eyebrow="Reset password"
        title={[{ text: 'Reset your' }, { text: 'password.', className: 'text-[var(--volt)]' }]}
        intro="Enter your new password below"
      >
        <div className="flex flex-col items-center text-center">
          <CheckCircle className="h-16 w-16 text-[var(--lime)]" aria-hidden="true" />
          <h2 className="mt-6 font-display text-4xl font-black uppercase italic leading-none">
            Password Reset Successful!
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-300">
            Your password has been reset successfully. Redirecting to login...
          </p>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      testId="reset-password-page"
      eyebrow="Reset password"
      title={[{ text: 'Reset your' }, { text: 'password.', className: 'text-[var(--volt)]' }]}
      intro="Enter your new password below"
    >
      <form onSubmit={handleSubmit} className="grid gap-5">
        <Field
          id="password"
          label="New Password"
          type="password"
          icon={Lock}
          placeholder="Enter new password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          minLength={6}
        />

        <Field
          id="confirmPassword"
          label="Confirm Password"
          type="password"
          icon={Lock}
          placeholder="Confirm new password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          required
          minLength={6}
        />

        <AuthButton loading={loading} loadingLabel="Resetting Password...">
          Reset Password
        </AuthButton>

        <div className="text-center">
          <button
            type="button"
            onClick={() => navigate('/login')}
            className="font-mono-data text-xs uppercase tracking-[0.2em] text-slate-300 transition-colors hover:text-[var(--volt)]"
          >
            Back to Login
          </button>
        </div>
      </form>
    </AuthLayout>
  );
};

export default ResetPasswordPage;
