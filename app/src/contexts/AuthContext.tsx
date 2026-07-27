import { createContext, useContext, useEffect, useState, ReactNode } from "react";

type User = {
  email: string;
  name: string;
  role: string;
  phone?: string;
  bio?: string;
};

type AuthContextValue = {
  user: User | null;
  login: (email: string) => void;
  logout: () => void;
  updateProfile: (patch: Partial<User>) => void;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const STORAGE_KEY = "ec_auth_user";

const deriveName = (email: string) => {
  const local = email.split("@")[0] || "User";
  return local
    .replace(/[._-]+/g, " ")
    .split(" ")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
};

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    if (user) localStorage.setItem(STORAGE_KEY, JSON.stringify(user));
    else localStorage.removeItem(STORAGE_KEY);
  }, [user]);
  useEffect(() => {
    let cancelled = false;
    import("@/generated/api/session")
      .then(({ listSession }) => listSession())
      .then((result) => { if (!cancelled) setUser(result as User); })
      .catch(() => { if (!cancelled) setUser(null); });
    return () => { cancelled = true; };
  }, []);

  const login = (email: string) => {
    setUser({
      email,
      name: deriveName(email),
      role: "Super Admin",
      phone: "",
      bio: "",
    });
  };

  const logout = () => {
    import("@/generated/api/session")
      .then(({ deleteSession }) => deleteSession(undefined))
      .catch(() => undefined)
      .finally(() => setUser(null));
  };
  const updateProfile = (patch: Partial<User>) =>
    setUser((u) => (u ? { ...u, ...patch } : u));

  return (
    <AuthContext.Provider value={{ user, login, logout, updateProfile }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
};
