import { useEffect } from 'react';
import { Outlet } from 'react-router-dom';
import { Nav } from './components/site/Nav';
import { Footer, MobileSignupBar } from './components/site/Footer';
import './landing.css';

// Shell for the new landing pages: the design's dark theme is scoped to
// `.pa-landing` (see landing.css) so the rest of the app is untouched.
// (Route-change scroll restoration is handled globally by the app's
// ScrollToTop component.)
export default function LandingShell() {
  return (
    <div className="pa-landing grain min-h-screen bg-[#07090E] text-slate-50">
      <Nav />
      <main>
        <Outlet />
      </main>
      <Footer />
      <MobileSignupBar />
    </div>
  );
}
