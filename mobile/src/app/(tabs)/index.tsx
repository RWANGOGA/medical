import { useAuth } from "../../context/AuthContext";
import { navRole } from "../../constants/navigation";
import { LoadingState } from "../../components/ui";
import { ClinicianHome } from "../../features/home/ClinicianHome";
import { AdminHome } from "../../features/home/AdminHome";
import { PendingHome, PublicHome } from "../../features/home/PublicHome";

/** One home route, a different home per role. */
export default function HomeScreen() {
  const { user, isLoading } = useAuth();
  if (isLoading) return <LoadingState />;
  switch (navRole(user)) {
    case "admin":
      return <AdminHome />;
    case "clinician":
    case "lab":
      return <ClinicianHome />;
    case "pending":
      return <PendingHome />;
    default:
      return <PublicHome />;
  }
}
