import {
  Users,
  UserX,
  UsersRound,
  MessageSquare,
  TrendingUp,
  Mail,
  MessageCircle,
  Clock,
  Calendar,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { AdminLayout } from "@/components/layout/AdminLayout";

const Dashboard = () => {
  const navigate = useNavigate();

  const metrics = [
    { title: "Registered", value: "245", icon: Users, trend: "+12 today" },
    { title: "Unassigned", value: "23", icon: UserX, trend: "-5 today" },
    { title: "Groups", value: "8", icon: UsersRound, trend: "Active" },
    { title: "Messages Today", value: "12", icon: MessageSquare, trend: "Sent" },
  ];

  const groupDistribution = [
    { name: "VIP", count: 45, color: "bg-primary" },
    { name: "Media", count: 30, color: "bg-warning" },
    { name: "Standard", count: 170, color: "bg-success" },
    { name: "Unassigned", count: 23, color: "bg-muted" },
  ];

  const communicationPrefs = [
    { name: "Email Only", count: 56, icon: Mail },
    { name: "WhatsApp Only", count: 34, icon: MessageCircle },
    { name: "Both", count: 155, icon: TrendingUp },
    { name: "None", count: 0, icon: UserX },
  ];

  const recentActivity = [
    { action: "John Smith assigned to VIP Group", time: "2 min ago" },
    { action: "Gala Dinner activity updated", time: "1 hour ago" },
    { action: "Welcome email sent to 15 users", time: "3 hours ago" },
    { action: "Media Group created", time: "5 hours ago" },
    { action: "Sophia Martinez registered", time: "6 hours ago" },
    { action: "Pit Lane Tour capacity raised to 40", time: "yesterday" },
    { action: "Bulk-assigned 12 attendees to Standard", time: "yesterday" },
  ];

  return (
    <AdminLayout>
      <div className="p-6 lg:p-8 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h1 className="text-3xl font-display font-semibold tracking-tight">Dashboard</h1>
            <p className="text-muted-foreground">Overview of your event management</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => navigate("/users?filter=unassigned")}>
              <UserX className="h-4 w-4 mr-2" /> View Unassigned Users
            </Button>
            <Button variant="outline" onClick={() => navigate("/activities")}>
              <Calendar className="h-4 w-4 mr-2" /> Create Activity
            </Button>
            <Button onClick={() => navigate("/messages")}>
              <MessageSquare className="h-4 w-4 mr-2" /> Send Message
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {metrics.map((metric, index) => (
            <Card key={index} className="shadow-card">
              <CardContent className="p-6">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-muted-foreground uppercase tracking-wide">{metric.title}</p>
                    <p className="text-3xl font-bold text-foreground">{metric.value}</p>
                    <p className="text-sm text-success">{metric.trend}</p>
                  </div>
                  <div className="h-12 w-12 bg-primary/10 rounded-lg flex items-center justify-center">
                    <metric.icon className="h-6 w-6 text-primary" />
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="shadow-card">
            <CardHeader><CardTitle>Group Distribution</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              {groupDistribution.map((group, index) => (
                <div key={index} className="flex items-center justify-between">
                  <div className="flex items-center space-x-3">
                    <div className={`h-3 w-3 rounded-full ${group.color}`} />
                    <span className="font-medium">{group.name}</span>
                  </div>
                  <span className="text-2xl font-bold">{group.count}</span>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card className="shadow-card">
            <CardHeader><CardTitle>Communication Preferences</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              {communicationPrefs.map((pref, index) => (
                <div key={index} className="flex items-center justify-between">
                  <div className="flex items-center space-x-3">
                    <pref.icon className="h-4 w-4 text-muted-foreground" />
                    <span className="font-medium">{pref.name}</span>
                  </div>
                  <span className="text-2xl font-bold">{pref.count}</span>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        <Card className="shadow-card">
          <CardHeader><CardTitle>Recent Activity</CardTitle></CardHeader>
          <CardContent>
            <div className="space-y-4">
              {recentActivity.map((activity, index) => (
                <div key={index} className="flex items-center space-x-3 py-2">
                  <Clock className="h-4 w-4 text-muted-foreground" />
                  <div className="flex-1"><p className="text-sm font-medium">{activity.action}</p></div>
                  <span className="text-xs text-muted-foreground">{activity.time}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </AdminLayout>
  );
};

export default Dashboard;
