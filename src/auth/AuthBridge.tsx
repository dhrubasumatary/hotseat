import { AuthKitProvider, useAuth } from "@workos-inc/authkit-react";
import {
  ConvexProvider,
  ConvexProviderWithAuth,
  ConvexReactClient,
} from "convex/react";
import { createContext, useCallback, useContext, useMemo } from "react";
import type { ReactNode } from "react";

interface OptionalAuthValue {
  configured: boolean;
  isLoading: boolean;
  isAuthenticated: boolean;
  userId: string | null;
  userEmail: string | null;
  signIn: (returnTo?: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const OptionalAuthContext = createContext<OptionalAuthValue>({
  configured: false,
  isLoading: false,
  isAuthenticated: false,
  userId: null,
  userEmail: null,
  signIn: async () => {},
  signOut: async () => {},
});

export function useOptionalAuth() {
  return useContext(OptionalAuthContext);
}

function useWorkosConvexAuth() {
  const { isLoading, user, getAccessToken } = useAuth();

  const fetchAccessToken = useCallback(
    async ({ forceRefreshToken }: { forceRefreshToken: boolean }) => {
      if (!user) return null;
      try {
        const token = await getAccessToken(
          forceRefreshToken ? { forceRefresh: true } : undefined
        );
        if (forceRefreshToken && !token) return null;
        return token ?? null;
      } catch {
        return null;
      }
    },
    [user, getAccessToken]
  );

  return useMemo(
    () => ({
      isLoading,
      isAuthenticated: Boolean(user),
      fetchAccessToken,
    }),
    [isLoading, user, fetchAccessToken]
  );
}

function WorkosStateBridge({ children }: { children: ReactNode }) {
  const { isLoading, user, signIn, signOut } = useAuth();

  const value = useMemo<OptionalAuthValue>(
    () => ({
      configured: true,
      isLoading,
      isAuthenticated: Boolean(user),
      userId: user?.id ?? null,
      userEmail: user?.email ?? null,
      signIn: async (returnTo?: string) => {
        const nextReturnTo =
          returnTo || `${window.location.pathname}${window.location.search}`;
        await signIn({ state: { returnTo: nextReturnTo } });
      },
      signOut: async () => {
        await signOut();
      },
    }),
    [isLoading, user, signIn, signOut]
  );

  return (
    <OptionalAuthContext.Provider value={value}>
      {children}
    </OptionalAuthContext.Provider>
  );
}

export function AppProviders({
  convex,
  workosClientId,
  workosRedirectUri,
  children,
}: {
  convex: ConvexReactClient;
  workosClientId?: string;
  workosRedirectUri?: string;
  children: ReactNode;
}) {
  if (!workosClientId) {
    return <ConvexProvider client={convex}>{children}</ConvexProvider>;
  }

  return (
    <AuthKitProvider
      clientId={workosClientId}
      redirectUri={workosRedirectUri}
      devMode={window.location.protocol === "http:"}
      onRedirectCallback={({ state }) => {
        let nextPath = "/";
        if (typeof state?.returnTo === "string") {
          try {
            const target = new URL(state.returnTo, window.location.origin);
            if (target.origin === window.location.origin) {
              nextPath = `${target.pathname}${target.search}`;
            }
          } catch {
            // Ignore invalid returnTo state
          }
        }
        window.history.replaceState({}, "", nextPath);
        window.dispatchEvent(new PopStateEvent("popstate"));
      }}
    >
      <ConvexProviderWithAuth client={convex} useAuth={useWorkosConvexAuth}>
        <WorkosStateBridge>{children}</WorkosStateBridge>
      </ConvexProviderWithAuth>
    </AuthKitProvider>
  );
}
