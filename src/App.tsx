import { lazy, Suspense } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { ThemeProvider } from "@/components/theme-provider";

const routerFuture = { v7_startTransition: true, v7_relativeSplatPath: true };
import { AuthProvider } from "@/contexts/AuthContext";
import PWABanner from "@/components/PWABanner";

const Landing = lazy(() => import("./pages/Landing"));
const Login = lazy(() => import("./pages/Login"));
const DashboardLayout = lazy(() => import("./components/DashboardLayout"));
const DashboardHome = lazy(() => import("./pages/dashboard/DashboardHome"));
const Subjects = lazy(() => import("./pages/dashboard/Subjects"));
const SubjectDetail = lazy(() => import("./pages/dashboard/SubjectDetail"));
const MySubjects = lazy(() => import("./pages/dashboard/MySubjects"));
const MyAttendance = lazy(() => import("./pages/dashboard/MyAttendance"));
const MyScores = lazy(() => import("./pages/dashboard/MyScores"));
const MyEngagement = lazy(() => import("./pages/dashboard/MyEngagement"));
const Insights = lazy(() => import("./pages/dashboard/Insights"));
const LearningAssistant = lazy(() => import("./pages/dashboard/LearningAssistant"));
const Settings = lazy(() => import("./pages/dashboard/Settings"));
const Programs = lazy(() => import("./pages/dashboard/Programs"));
const Reports = lazy(() => import("./pages/dashboard/Reports"));
const EnhancedReports = lazy(() => import("./pages/dashboard/EnhancedReports"));
const CommunicationHub = lazy(() => import("./pages/dashboard/CommunicationHub"));
const EnhancedUX = lazy(() => import("./pages/dashboard/EnhancedUX"));
const AdministrativeFeatures = lazy(() => import("./pages/dashboard/AdministrativeFeatures"));
const EnhancedSecurity = lazy(() => import("./pages/dashboard/EnhancedSecurity"));
const AdminApprovals = lazy(() => import("./pages/dashboard/AdminApprovals"));
const AdminStaffRequests = lazy(() => import("./pages/dashboard/AdminStaffRequests"));
const AdminStaffInvitations = lazy(() => import("./pages/dashboard/AdminStaffInvitations"));
const AdminUserManagement = lazy(() => import("./pages/dashboard/AdminUserManagement"));
const AdminEngagementAnalytics = lazy(() => import("./pages/dashboard/AdminEngagementAnalytics"));
const ParentPerformance = lazy(() => import("./pages/dashboard/ParentPerformance"));
const ParentAccessRequests = lazy(() => import("./pages/dashboard/ParentAccessRequests"));
const GuidanceReferrals = lazy(() => import("./pages/dashboard/GuidanceReferrals"));
const GuidanceEngagement = lazy(() => import("./pages/dashboard/GuidanceEngagement"));
const StudentFeedback = lazy(() => import("./pages/dashboard/StudentFeedback"));
const InstructorFeedback = lazy(() => import("./pages/dashboard/InstructorFeedback"));
const StudentEngagementMonitoring = lazy(() => import("./pages/dashboard/StudentEngagementMonitoring"));
const NotFound = lazy(() => import("./pages/NotFound"));
const RequestStaffAccount = lazy(() => import("./pages/RequestStaffAccount"));
const CompleteStudentRegistration = lazy(() => import("./pages/CompleteStudentRegistration"));
const CompleteParentRegistration = lazy(() => import("./pages/CompleteParentRegistration"));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));

function PageFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <p className="text-sm text-muted-foreground">Loading EDGE…</p>
    </div>
  );
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

const App = () => (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false} storageKey="edge-theme">
      <AuthProvider>
        <TooltipProvider>
          <Toaster />
          <Sonner />
          <PWABanner />
          <BrowserRouter future={routerFuture}>
            <Suspense fallback={<PageFallback />}>
              <Routes>
                <Route path="/" element={<Landing />} />
                <Route path="/login" element={<Login />} />
                <Route path="/forgot-password" element={<ForgotPassword />} />
                <Route path="/reset-password" element={<ResetPassword />} />
                <Route path="/request-staff-account" element={<RequestStaffAccount />} />
                <Route path="/complete-registration" element={<CompleteStudentRegistration />} />
                <Route path="/complete-parent-registration" element={<CompleteParentRegistration />} />
                <Route path="/dashboard" element={<DashboardLayout />}>
                  <Route index element={<DashboardHome />} />
                  <Route path="subjects" element={<Subjects />} />
                  <Route path="subjects/:id" element={<SubjectDetail />} />
                  <Route path="my-subjects" element={<MySubjects />} />
                  <Route path="my-attendance" element={<MyAttendance />} />
                  <Route path="my-scores" element={<MyScores />} />
                  <Route path="my-engagement" element={<MyEngagement />} />
                  <Route path="insights" element={<Insights />} />
                  <Route path="student-engagement" element={<StudentEngagementMonitoring />} />
                  <Route path="learning-assistant" element={<LearningAssistant />} />
                  <Route path="enhanced-ux" element={<EnhancedUX />} />
                  <Route path="administrative" element={<AdministrativeFeatures />} />
                  <Route path="enhanced-security" element={<EnhancedSecurity />} />
                  <Route path="communication" element={<CommunicationHub />} />
                  <Route path="enhanced-reports" element={<EnhancedReports />} />
                  <Route path="settings" element={<Settings />} />
                  <Route path="programs" element={<Programs />} />
                  <Route path="reports" element={<Reports />} />
                  <Route path="admin/user-management" element={<AdminUserManagement />} />
                  <Route path="admin/approvals" element={<AdminApprovals />} />
                  <Route path="admin/staff-requests" element={<AdminStaffRequests />} />
                  <Route path="admin/staff-invitations" element={<AdminStaffInvitations />} />
                  <Route path="admin/engagement-analytics" element={<AdminEngagementAnalytics />} />
                  <Route path="parent-performance" element={<ParentPerformance />} />
                  <Route path="parent-access" element={<ParentAccessRequests />} />
                  <Route path="guidance-referrals" element={<GuidanceReferrals />} />
                  <Route path="guidance-engagement" element={<GuidanceEngagement />} />
                  <Route path="feedback" element={<StudentFeedback />} />
                  <Route path="instructor-feedback" element={<InstructorFeedback />} />
                </Route>
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </TooltipProvider>
      </AuthProvider>
    </ThemeProvider>
  </QueryClientProvider>
);

export default App;
