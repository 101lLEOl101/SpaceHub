import { create } from "zustand";
import type { User, Platform } from "../types";
import {
  fetchMe,
  login as apiLogin,
  loginWithGoogle as apiLoginWithGoogle,
  logout as apiLogout,
  updateProfile as apiUpdateProfile,
  type ProfilePatch,
} from "../api/auth";

interface AuthState {
  user: User | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  loginWithGoogle: (idToken: string) => Promise<void>;
  logout: () => void;
  loadUser: () => Promise<void>;
  updatePlatforms: (platforms: Platform[]) => Promise<void>;
  updateProfile: (patch: ProfilePatch) => Promise<User>;
}

export const useAuth = create<AuthState>((set) => ({
  user: null,
  loading: true,

  login: async (username, password) => {
    await apiLogin(username, password);
    const user = await fetchMe();
    set({ user });
  },

  loginWithGoogle: async (idToken) => {
    await apiLoginWithGoogle(idToken);
    const user = await fetchMe();
    set({ user });
  },

  logout: () => {
    apiLogout();
    set({ user: null });
  },

  loadUser: async () => {
    const token = localStorage.getItem("access");
    if (!token) {
      set({ loading: false });
      return;
    }
    try {
      const user = await fetchMe();
      set({ user, loading: false });
    } catch {
      set({ user: null, loading: false });
    }
  },

  updatePlatforms: async (platforms) => {
    const user = await apiUpdateProfile({ platforms });
    set({ user });
  },

  updateProfile: async (patch) => {
    const user = await apiUpdateProfile(patch);
    set({ user });
    return user;
  },
}));
