import { useState } from 'react';
import { session } from './api.js';
import Auth from './Auth.jsx';
import Live from './Live.jsx';

export default function App() {
  const [user, setUser] = useState(() => session.get()?.user || null);
  if (!user) return <Auth onDone={(s) => { session.set(s); setUser(s.user); }} />;
  return <Live user={user} onLogout={() => { session.clear(); setUser(null); }} />;
}
