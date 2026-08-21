import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  FolderKanban,
  Layers,
  ListChecks,
  Server,
  AlertTriangle,
} from 'lucide-react';
import JobLogoIcon from './JobLogoIcon';

const navItems = [
  {
    section: 'Overview',
    items: [
      { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
    ],
  },
  {
    section: 'Management',
    items: [
      { to: '/projects', icon: FolderKanban, label: 'Projects' },
      { to: '/queues', icon: Layers, label: 'Queues' },
      { to: '/jobs', icon: ListChecks, label: 'Jobs' },
    ],
  },
  {
    section: 'Infrastructure',
    items: [
      { to: '/workers', icon: Server, label: 'Workers' },
      { to: '/dlq', icon: AlertTriangle, label: 'Dead Letter Queue' },
    ],
  },
];

export default function Sidebar() {
  const location = useLocation();

  return (
    <aside className="sidebar">
      <div className="sidebar-logo">
        <JobLogoIcon size={38} />
        <span className="logo-text">Job Scheduler</span>
      </div>

      <nav className="sidebar-nav">
        {navItems.map((section) => (
          <div key={section.section} className="nav-section">
            <div className="nav-section-title">{section.section}</div>
            {section.items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `nav-item ${isActive ? 'active' : ''}`
                }
              >
                <item.icon className="nav-icon" size={20} />
                <span>{item.label}</span>
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
    </aside>
  );
}
