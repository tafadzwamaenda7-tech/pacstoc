import { useEffect, useState } from "react";
import { getStoredUser } from "../api.js";

export function useRole() {
  const [user, setUser] = useState(() => getStoredUser());

  useEffect(() => {
    function sync() { setUser(getStoredUser()); }
    window.addEventListener("storage", sync);
    window.addEventListener("pacstoc:userchange", sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener("pacstoc:userchange", sync);
    };
  }, []);

  const role = (user?.role || "viewer").toLowerCase();
  return {
    user,
    role,
    isViewer: role === "viewer",
    isManager: role === "manager",
    isController: role === "controller",
    canManage: role === "manager" || role === "controller",
    canAdmin: role === "manager",
  };
}
