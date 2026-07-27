import { createContext, useContext, useState, ReactNode } from "react";

export type Notification = {
  id: string;
  title: string;
  description: string;
  time: string;
  read: boolean;
  type: "info" | "success" | "warning" | "alert";
};

type Ctx = {
  notifications: Notification[];
  unreadCount: number;
  markRead: (id: string) => void;
  markAllRead: () => void;
  remove: (id: string) => void;
  clearAll: () => void;
};

const NotificationsContext = createContext<Ctx | undefined>(undefined);

const seed: Notification[] = [
  { id: "n1", title: "New registration", description: "Sophia Martinez just registered for F1 Monaco 2025.", time: "2m ago", read: false, type: "success" },
  { id: "n2", title: "Unassigned users", description: "23 attendees are still waiting for group assignment.", time: "1h ago", read: false, type: "warning" },
  { id: "n3", title: "Message delivered", description: "Welcome email sent to 124 VIP guests (96% delivery).", time: "3h ago", read: false, type: "info" },
  { id: "n4", title: "Activity updated", description: "Gala Dinner location changed to Hotel de Paris.", time: "yesterday", read: true, type: "info" },
  { id: "n5", title: "Failed delivery", description: "5 emails bounced in the latest media campaign.", time: "2d ago", read: true, type: "alert" },
];

export const NotificationsProvider = ({ children }: { children: ReactNode }) => {
  const [notifications, setNotifications] = useState<Notification[]>(seed);

  const value: Ctx = {
    notifications,
    unreadCount: notifications.filter((n) => !n.read).length,
    markRead: (id) => setNotifications((list) => list.map((n) => (n.id === id ? { ...n, read: true } : n))),
    markAllRead: () => setNotifications((list) => list.map((n) => ({ ...n, read: true }))),
    remove: (id) => setNotifications((list) => list.filter((n) => n.id !== id)),
    clearAll: () => setNotifications([]),
  };

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
};

export const useNotifications = () => {
  const ctx = useContext(NotificationsContext);
  if (!ctx) throw new Error("useNotifications must be used within NotificationsProvider");
  return ctx;
};
