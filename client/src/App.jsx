import { AuthProvider, useAuth } from './lib/auth.jsx';
import AuthScreen from './components/AuthScreen.jsx';
import MatchScreen from './components/MatchScreen.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import { LoadingState } from './components/States.jsx';

function AppShell() {
  const { user, checking } = useAuth();

  if (checking) {
    return (
      <main className="main-content" id="main-content">
        <LoadingState />
      </main>
    );
  }

  return user ? <MatchScreen /> : <AuthScreen />;
}

export default function App() {
  return (
    <ErrorBoundary message="Something went wrong. Please reload.">
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
