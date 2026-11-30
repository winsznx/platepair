import { createBrowserRouter, Navigate } from 'react-router';
import { PlainOutlet, RequireAuth, WorkspaceLayout } from './layout';
import { LandingPage } from '../pages/landing';
import { RegisterPage, ResetPasswordPage, SignInPage } from '../pages/auth-pages';
import { DemoPage, JoinPage, SetupPage } from '../pages/setup-demo';
import { JobsPage, NewJobPage } from '../pages/jobs';
import { JobPage } from '../pages/job/job-page';
import { CapturePage } from '../pages/job/capture';
import { EvidenceDetailPage } from '../pages/evidence-detail';
import { ReviewQueuePage, SharedReviewPage, TeamPage, WorkspaceSettingsPage } from '../pages/workspace-pages';
import { ProfileDetailPage, ProfileEditorPage, ProfilesPage } from '../pages/profiles';
import { AccountSettingsPage, DeviceSettingsPage, HelpPage, NotFoundPage } from '../pages/settings-help';

export const router = createBrowserRouter([
  {
    element: <PlainOutlet />,
    children: [
      { path: '/', element: <LandingPage /> },
      { path: '/sign-in', element: <SignInPage /> },
      { path: '/register', element: <RegisterPage /> },
      { path: '/reset-password', element: <ResetPasswordPage /> },
      { path: '/demo', element: <DemoPage /> },
      { path: '/help', element: <HelpPage /> },
      { path: '/settings/device', element: <DeviceSettingsPage /> },
      { path: '/setup', element: <RequireAuth><SetupPage /></RequireAuth> },
      { path: '/join', element: <RequireAuth><JoinPage /></RequireAuth> },
      { path: '/settings/account', element: <RequireAuth><AccountSettingsPage /></RequireAuth> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  {
    path: '/app/:workspaceId',
    element: <RequireAuth><WorkspaceLayout /></RequireAuth>,
    children: [
      { index: true, element: <Navigate to="jobs" replace /> },
      { path: 'jobs', element: <JobsPage /> },
      { path: 'jobs/new', element: <NewJobPage /> },
      { path: 'jobs/:jobId', element: <JobPage /> },
      { path: 'jobs/:jobId/capture/:requirementId', element: <CapturePage /> },
      { path: 'jobs/:jobId/evidence/:evidenceId', element: <EvidenceDetailPage /> },
      { path: 'review', element: <ReviewQueuePage /> },
      { path: 'shared/:jobId', element: <SharedReviewPage /> },
      { path: 'profiles', element: <ProfilesPage /> },
      { path: 'profiles/new', element: <ProfileEditorPage /> },
      { path: 'profiles/:profileId', element: <ProfileDetailPage /> },
      { path: 'team', element: <TeamPage /> },
      { path: 'settings', element: <WorkspaceSettingsPage /> },
    ],
  },
]);
