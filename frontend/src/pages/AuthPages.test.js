import React from 'react';
import { renderToString } from 'react-dom/server';
import LoginPage from './LoginPage';
import RegisterPage from './RegisterPage';
import ResetPasswordPage from './ResetPasswordPage';

// The repo has no DOM test setup (no @testing-library), so the auth pages
// are asserted via server rendering: it proves the pages render in the new
// landing shell with every field, link and test id intact.
//
// react-router-dom v7 does not resolve under this repo's jest setup, so the
// router is mocked virtually — the pages only use Link, useNavigate and
// useSearchParams, all covered below. The mock is routing-neutral except
// for the search string, which the reset-password tests drive directly.

let mockSearch = '';
const mockNavigate = jest.fn();

jest.mock(
  'react-router-dom',
  () => {
    const React = require('react');
    return {
      Link: ({ to, children, ...props }) =>
        React.createElement('a', { href: to, ...props }, children),
      useNavigate: () => mockNavigate,
      useSearchParams: () => [new URLSearchParams(mockSearch), jest.fn()],
      useLocation: () => ({ pathname: '/login', search: mockSearch }),
    };
  },
  { virtual: true }
);

jest.mock('../lib/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: false,
    isSuperAdmin: false,
    isEventOrganizer: false,
    loading: false,
  }),
}));

jest.mock('../lib/firebase', () => ({
  signInWithEmail: jest.fn(),
  signInWithGoogle: jest.fn(),
}));

// axios ships ESM-only entry (index.js) which this repo's jest setup cannot
// parse (node_modules is transform-ignored). The pages only use axios.post.
jest.mock('axios', () => ({
  __esModule: true,
  default: { post: jest.fn(), get: jest.fn() },
}));

describe('auth pages in the new landing design', () => {
  it('login renders the landing card with the real logo and every field', () => {
    const html = renderToString(<LoginPage />);
    expect(html).toContain('data-testid="login-card"');
    expect(html).toContain('data-testid="login-form"');
    expect(html).toContain('data-testid="email-input"');
    expect(html).toContain('data-testid="password-input"');
    expect(html).toContain('data-testid="login-submit-button"');
    expect(html).toContain('data-testid="google-login-button"');
    expect(html).toContain('Forgot password?');
    expect(html).toContain('Create account');
    // Real red-triangle logo, not the old shell's logo-final.png.
    expect(html).toContain('/images/powerauction-logo.png');
    // No old-design markup survives.
    expect(html).not.toContain('pa-auth');
    expect(html).not.toContain('logo-final.png');
  });

  it('register renders every field, terms and captcha', () => {
    const html = renderToString(<RegisterPage />);
    expect(html).toContain('data-testid="register-card"');
    expect(html).toContain('id="display_name"');
    expect(html).toContain('id="email"');
    expect(html).toContain('id="mobile_number"');
    expect(html).toContain('id="password"');
    expect(html).toContain('id="role"');
    expect(html).toContain('id="terms"');
    expect(html).toContain('captcha-container');
    expect(html).toContain('Create account');
    expect(html).toContain('/images/powerauction-logo.png');
    expect(html).not.toContain('pa-auth');
    expect(html).not.toContain('logo-final.png');
  });

  it('reset password renders the form when a token is present', () => {
    mockSearch = 'token=abc';
    const html = renderToString(<ResetPasswordPage />);
    expect(html).toContain('data-testid="reset-password-page"');
    expect(html).toContain('id="password"');
    expect(html).toContain('id="confirmPassword"');
    expect(html).toContain('Reset Password');
    expect(html).toContain('/images/powerauction-logo.png');
    expect(html).not.toContain('pa-auth');
  });

  it('reset password shows the invalid-link state without a token', () => {
    mockSearch = '';
    const html = renderToString(<ResetPasswordPage />);
    expect(html).toContain('Invalid Reset Link');
    expect(html).toContain('Back to Login');
  });
});
