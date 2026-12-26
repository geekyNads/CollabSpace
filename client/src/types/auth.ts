export interface AuthUser {
  id: string;
  name: string;
  email: string;
  createdAt?: string;
}

export interface LoginResult {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
}

export interface RefreshResult {
  accessToken: string;
  refreshToken: string;
}

export interface BackendApiResponse<T> {
  success: boolean;
  message?: string;
  data?: T;
}
