import { LogOut, Search } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function Header() {
  const { user, logout } = useAuth();

  return (
    <header className="header">
      <div className="header-left">
        <div className="header-search">
          <Search size={16} color="#71717A" />
          <input type="text" placeholder="Search jobs, queues, projects..." />
        </div>
        <div className="header-status">
          <span className="status-dot" />
          <span>System Online</span>
        </div>
      </div>

      <div className="header-right">
        <div className="header-user">
          <div className="avatar">
            {user?.name?.charAt(0).toUpperCase() || 'U'}
          </div>
          <span className="user-name">
            {user?.name || 'Admin'}
          </span>
        </div>
        <button
          className="header-logout-btn"
          onClick={logout}
          title="Sign out"
        >
          <LogOut size={16} />
        </button>
      </div>
    </header>
  );
}

