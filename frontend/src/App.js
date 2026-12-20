import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import { Toaster } from '@/components/ui/sonner';
import '@/App.css';

// Pages
import LoginPage from '@/pages/LoginPage';
import RegisterPage from '@/pages/RegisterPage';
import ResetPasswordPage from '@/pages/ResetPasswordPage';
import SuperAdminDashboard from '@/pages/SuperAdminDashboard';
import TeamDashboard from '@/pages/TeamDashboard';
import AuctionDisplay from '@/pages/AuctionDisplay';
import StreamOverlay from '@/pages/StreamOverlay';
import EventManagement from '@/pages/EventManagement';
import CategoryManagement from '@/pages/CategoryManagement';
import TeamManagement from '@/pages/TeamManagement';
import PlayerManagement from '@/pages/PlayerManagement';
import PriorityPlayers from '@/pages/PriorityPlayers';
import SoldPlayersManagement from '@/pages/SoldPlayersManagement';
import AuctionControl from '@/pages/AuctionControl';
import SponsorManagement from '@/pages/SponsorManagement';
import Analytics from '@/pages/Analytics';
import PublicPlayerRegistration from '@/pages/PublicPlayerRegistration';
import PlayerRegistrationManagement from '@/pages/PlayerRegistrationManagement';
import PublicTeamStats from '@/pages/PublicTeamStats';
import TestPage from '@/pages/TestPage';
import PromoteToAdmin from '@/pages/PromoteToAdmin';
import LogoutPage from '@/pages/LogoutPage';
import CloudinaryTest from '@/pages/CloudinaryTest';
import ContactPage from '@/pages/ContactPage';
import UserManagement from '@/pages/UserManagement';
import Settings from '@/pages/Settings';
import PaymentGatewaySettings from '@/pages/PaymentGatewaySettings';
import EventPayments from '@/pages/EventPayments';
import EventSettings from '@/pages/EventSettings';
import DisplayBoardSettings from '@/pages/DisplayBoardSettings';
import EventMembers from '@/pages/EventMembers';
import EventSchedule from '@/pages/EventSchedule';
import TournamentMatches from '@/pages/TournamentMatches';
import MatchDay from '@/pages/MatchDay';
import MatchDetail from '@/pages/MatchDetail';
import PublicTournament from '@/pages/PublicTournament';
import OfficialAccess from '@/pages/OfficialAccess';
import OrganizerOnboarding from '@/pages/OrganizerOnboarding';
import LivePlayerBoard from '@/pages/LivePlayerBoard';
import LiveTeamsBoard from '@/pages/LiveTeamsBoard';
import ProtectedRoute from '@/components/ProtectedRoute';

// Marketing product pages (new site IA)
import PlayerRegistrationPage from '@/marketing/pages/PlayerRegistrationPage';
import LiveAuctionPage from '@/marketing/pages/LiveAuctionPage';
import TeamManagementPage from '@/marketing/pages/TeamManagementPage';
import AuctionDashboardPage from '@/marketing/pages/AuctionDashboardPage';
import { BlogPostPage } from '@/marketing/pages/BlogPages';
import ScrollToTop from '@/marketing/components/ScrollToTop';

// New landing site (ported from the offline design snapshot, branch
// feature/landing-page-redesign) — dark broadcast-style design.
import LandingShell from '@/marketing/landing/LandingShell';
import LandingHome from '@/marketing/landing/pages/Home';
import LandingAbout from '@/marketing/landing/pages/About';
import LandingServices from '@/marketing/landing/pages/Services';
import LandingBlog from '@/marketing/landing/pages/Blog';
import LandingBlogPost from '@/marketing/landing/pages/BlogPost';
import LandingFaq from '@/marketing/landing/pages/Faq';
import LandingContact from '@/marketing/landing/pages/Contact';
import LandingSignUp from '@/marketing/landing/pages/SignUp';
import LandingPricing from '@/marketing/landing/pages/Pricing';
import LandingFeatures from '@/marketing/landing/pages/Features';
import LandingHowItWorks from '@/marketing/landing/pages/HowItWorks';
import LandingSports from '@/marketing/landing/pages/Sports';
import LandingPrivacy from '@/marketing/landing/pages/Privacy';
import LandingTerms from '@/marketing/landing/pages/Terms';

// Dashboard redirect component for authenticated users
const DashboardRedirect = () => {
  const { isAuthenticated, isSuperAdmin, isEventOrganizer, userProfile, loading } = useAuth();

  // Wait for auth to complete
  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen app-bg">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-white mx-auto mb-4"></div>
          <p className="text-white">Loading your dashboard...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  // Wait for user profile to load before redirecting
  if (!userProfile) {
    return (
      <div className="flex items-center justify-center min-h-screen app-bg">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-white mx-auto mb-4"></div>
          <p className="text-white">Loading your profile...</p>
        </div>
      </div>
    );
  }

  console.log('User profile in redirect:', userProfile);
  console.log('Is super admin:', isSuperAdmin);
  console.log('Is event organizer:', isEventOrganizer);

  if (isSuperAdmin) {
    return <Navigate to="/admin" replace />;
  }

  if (isEventOrganizer) {
    return <Navigate to="/admin" replace />;  // Event organizers also use admin dashboard
  }

  return <Navigate to="/team" replace />;
};

function App() {
  console.log('App component rendering...');
  console.log('Environment check:', {
    REACT_APP_FIREBASE_API_KEY: process.env.REACT_APP_FIREBASE_API_KEY ? 'SET' : 'NOT SET',
    REACT_APP_BACKEND_URL: process.env.REACT_APP_BACKEND_URL ? 'SET' : 'NOT SET'
  });

  // Error boundary for DOM errors
  const handleError = (error, errorInfo) => {
    if (error.message && (
      error.message.includes('removeChild') ||
      error.message.includes('The node to be removed is not a child of this node')
    )) {
      console.warn('DOM manipulation error caught and suppressed:', error.message);
      return;
    }
    console.error('App Error:', error, errorInfo);
  };

  return (
    <AuthProvider>
      <div className="App">
        <BrowserRouter>
          <ScrollToTop />
          <Routes>
            {/* Public marketing site — new landing design */}
            <Route element={<LandingShell />}>
              <Route path="/" element={<LandingHome />} />
              <Route path="/about" element={<LandingAbout />} />
              <Route path="/services" element={<LandingServices />} />
              <Route path="/features" element={<LandingFeatures />} />
              <Route path="/how-it-works" element={<LandingHowItWorks />} />
              <Route path="/sports" element={<LandingSports />} />
              <Route path="/pricing" element={<LandingPricing />} />
              <Route path="/blog" element={<LandingBlog />} />
              <Route path="/blog/:slug" element={<LandingBlogPost />} />
              <Route path="/faq" element={<LandingFaq />} />
              <Route path="/contact" element={<LandingContact />} />
              <Route path="/demo" element={<LandingContact />} />
              <Route path="/signup" element={<LandingSignUp />} />
              <Route path="/privacy-policy" element={<LandingPrivacy />} />
              <Route path="/terms-of-service" element={<LandingTerms />} />
              {/* Auth pages live in the landing shell too, so the new Nav
                  (with its Log in link) doesn't drop users into the old design. */}
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
            </Route>
            <Route path="/player-registration" element={<PlayerRegistrationPage />} />
            <Route path="/live-auction" element={<LiveAuctionPage />} />
            <Route path="/team-management" element={<TeamManagementPage />} />
            <Route path="/auction-dashboard" element={<AuctionDashboardPage />} />
            <Route path="/blog/what-is-a-sports-player-auction" element={<BlogPostPage />} />
            <Route
              path="/launch"
              element={
                <Navigate
                  to="/?utm_source=linkedin&utm_medium=social&utm_campaign=powerauction_launch&utm_content=founder_story"
                  replace
                />
              }
            />

            {/* App / public operational routes */}
            <Route path="/test" element={<TestPage />} />
            <Route path="/test-cloudinary" element={<CloudinaryTest />} />
            <Route path="/logout" element={<LogoutPage />} />
            <Route path="/contact-legacy" element={<ContactPage />} />
            <Route path="/promote-to-admin" element={<PromoteToAdmin />} />
            <Route path="/display/:eventId" element={<AuctionDisplay />} />
            {/* Public tournament page — fixtures, results, points table; no login */}
            <Route path="/tournament/:eventId" element={<PublicTournament />} />
            {/* Official access — private link + PIN, no account */}
            <Route path="/official/:token" element={<OfficialAccess />} />
            <Route path="/overlay/:eventId" element={<StreamOverlay />} />
            <Route path="/auctions/:eventId/register" element={<PublicPlayerRegistration />} />

            {/* Public Team Statistics - No authentication required */}
            <Route path="/public/team/:teamId/stats" element={<PublicTeamStats />} />

            {/* Public live broadcast boards (OBS / vMix) — token-scoped, no login */}
            <Route path="/live/:publicToken/player" element={<LivePlayerBoard />} />
            <Route path="/live/:publicToken/teams" element={<LiveTeamsBoard />} />

            {/* Dashboard redirect for authenticated users */}
            <Route path="/dashboard" element={<DashboardRedirect />} />

            {/* Super Admin Routes */}
            <Route
              path="/admin"
              element={
                <ProtectedRoute requireSuperAdmin>
                  <SuperAdminDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/onboarding"
              element={
                <ProtectedRoute requireSuperAdmin>
                  <OrganizerOnboarding />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/events"
              element={
                <ProtectedRoute requireSuperAdmin>
                  <EventManagement />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/categories/:eventId"
              element={
                <ProtectedRoute requireSuperAdmin>
                  <CategoryManagement />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/teams/:eventId"
              element={
                <ProtectedRoute requireSuperAdmin>
                  <TeamManagement />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/players/:eventId"
              element={
                <ProtectedRoute requireSuperAdmin>
                  <PlayerManagement />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/priority-players/:eventId"
              element={
                <ProtectedRoute requireSuperAdmin>
                  <PriorityPlayers />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/sold-players/:eventId"
              element={
                <ProtectedRoute requireSuperAdmin>
                  <SoldPlayersManagement />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/registrations/:eventId"
              element={
                <ProtectedRoute requireSuperAdmin>
                  <PlayerRegistrationManagement />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/auction/:eventId"
              element={
                <ProtectedRoute requireSuperAdmin>
                  <AuctionControl />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/sponsors/:eventId"
              element={
                <ProtectedRoute requireSuperAdmin>
                  <SponsorManagement />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/users"
              element={
                <ProtectedRoute requireSuperAdmin>
                  <UserManagement />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/settings"
              element={
                <ProtectedRoute requireSuperAdmin>
                  <Settings />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/payment-settings"
              element={
                <ProtectedRoute requireSuperAdmin>
                  <PaymentGatewaySettings />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/analytics/:eventId"
              element={
                <ProtectedRoute requireSuperAdmin>
                  <Analytics />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/events/:eventId/settings"
              element={
                <ProtectedRoute requireSuperAdmin>
                  <EventSettings />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/display-board/:eventId"
              element={
                <ProtectedRoute requireSuperAdmin>
                  <DisplayBoardSettings />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/events/:eventId/members"
              element={
                <ProtectedRoute requireSuperAdmin>
                  <EventMembers />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/events/:eventId/schedule"
              element={
                <ProtectedRoute requireSuperAdmin>
                  <EventSchedule />
                </ProtectedRoute>
              }
            />
            {/* Tournament conduction (KGRA modules) */}
            <Route
              path="/admin/events/:eventId/matches"
              element={
                <ProtectedRoute requireSuperAdmin>
                  <TournamentMatches />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/events/:eventId/matchday"
              element={
                <ProtectedRoute requireSuperAdmin>
                  <MatchDay />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/events/:eventId/matches/:matchId"
              element={
                <ProtectedRoute requireSuperAdmin>
                  <MatchDetail />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/events/:eventId/payments"
              element={
                <ProtectedRoute>
                  <EventPayments />
                </ProtectedRoute>
              }
            />

            {/* Team Routes */}
            <Route
              path="/team"
              element={
                <ProtectedRoute>
                  <TeamDashboard />
                </ProtectedRoute>
              }
            />
          </Routes>
        </BrowserRouter>
        <Toaster position="top-right" />
      </div>
    </AuthProvider>
  );
}

export default App;
