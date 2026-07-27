import { useState } from "react";
import { useEffect } from "react";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "@/hooks/use-toast";
import { User as UserIcon, Mail, Shield } from "lucide-react";

const Profile = () => {
  const { user, updateProfile } = useAuth();
  const [name, setName] = useState(user?.name ?? "");
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [bio, setBio] = useState(user?.bio ?? "");
  useEffect(() => {
    let cancelled = false;
    import("@/generated/api/profile")
      .then(({ listProfile }) => listProfile())
      .then((result) => {
        if (cancelled) return;
        const profile = result as { name?: string; phone?: string; bio?: string };
        if (profile.name !== undefined) setName(profile.name);
        if (profile.phone !== undefined) setPhone(profile.phone);
        if (profile.bio !== undefined) setBio(profile.bio);
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    (async () => {
      try {
        const { updateProfile: apiUpdateProfile } = await import("@/generated/api/profile");
        const updated = await apiUpdateProfile({ name, phone, bio } as never);
        updateProfile({ name: (updated as { name: string }).name ?? name, phone: (updated as { phone: string }).phone ?? phone, bio: (updated as { bio: string }).bio ?? bio });
        toast({ title: "Profile updated", description: "Your changes were saved." });
      } catch {
        toast({ title: "Profile update failed", description: "Could not reach the server. Please try again.", variant: "destructive" });
      }
    })();
  };

  return (
    <AdminLayout>
      <div className="p-8 space-y-6 max-w-4xl">
        <div>
          <h1 className="text-3xl font-display font-semibold tracking-tight">Profile</h1>
          <p className="text-muted-foreground mt-1">Manage your personal information and account.</p>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          <Card className="shadow-card md:col-span-1">
            <CardContent className="p-6 flex flex-col items-center text-center">
              <div className="h-24 w-24 rounded-full bg-gradient-primary flex items-center justify-center shadow-elevated">
                <UserIcon className="h-10 w-10 text-primary-foreground" />
              </div>
              <h3 className="mt-4 font-semibold text-lg">{user?.name}</h3>
              <p className="text-sm text-muted-foreground flex items-center gap-1.5 mt-1">
                <Mail className="h-3.5 w-3.5" /> {user?.email}
              </p>
              <Badge variant="secondary" className="mt-3 gap-1">
                <Shield className="h-3 w-3" /> {user?.role}
              </Badge>
            </CardContent>
          </Card>

          <Card className="shadow-card md:col-span-2">
            <CardHeader>
              <CardTitle>Personal Information</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSave} className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="name">Full Name</Label>
                    <Input id="name" value={name} onChange={(e) => setName(e.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="email">Email</Label>
                    <Input id="email" value={user?.email ?? ""} disabled />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="phone">Phone</Label>
                  <Input id="phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+1 555 0100" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="bio">Bio</Label>
                  <Textarea id="bio" value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Tell us about yourself" rows={4} />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={() => { setName(user?.name ?? ""); setPhone(user?.phone ?? ""); setBio(user?.bio ?? ""); }}>
                    Reset
                  </Button>
                  <Button type="submit">Save Changes</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    </AdminLayout>
  );
};

export default Profile;
