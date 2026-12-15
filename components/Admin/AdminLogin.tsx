
import React, { useState } from 'react';

interface AdminLoginProps {
    onLogin: () => void;
    notice?: string; // e.g. the session ended
    email?: string; // filled in
    overlay?: boolean; // on top of the page (what's on it stays as it was)
}

const AdminLogin: React.FC<AdminLoginProps> = ({ onLogin, notice, email: knownEmail = '', overlay = false }) => {
    const [email, setEmail] = useState(knownEmail);
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [isLoading, setIsLoading] = useState(false);

    const handleLogin = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsLoading(true);
        setError('');

        try {
            // Local fallback vs Relative path for Prod
            const baseUrl = import.meta.env.DEV ? 'http://localhost:3001' : '';
            const response = await fetch(`${baseUrl}/api/login`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ email, password }),
            });

            const data = await response.json();

            if (response.ok && data.success) {
                // Store JWT token locally for usage in API calls
                if (data.token) {
                    localStorage.setItem('authToken', data.token);
                }
                onLogin();
            } else {
                setError(data.error || 'Invalid credentials');
                setIsLoading(false);
            }
        } catch (err) {
            console.error('Login error:', err);
            setError('Failed to connect to server');
            setIsLoading(false);
        }
    };

    return (
        <div className={overlay
            ? 'fixed inset-0 z-[200] bg-bg-dark/80 backdrop-blur-sm flex items-center justify-center p-4'
            : 'min-h-screen bg-bg-dark flex items-center justify-center p-4'}
            {...(overlay ? { role: 'dialog', 'aria-modal': true, 'aria-label': 'Log in again' } : {})}>
            <div className="bg-surface-1 border border-black/10 p-8 rounded-2xl shadow-2xl w-full max-w-md backdrop-blur-md">
                <div className="text-center mb-8">
                    <h1 className="text-3xl font-serif font-bold text-transparent bg-clip-text bg-gradient-to-r from-lilac to-teal-accent mb-2">
                        Mayanov Admin
                    </h1>
                    <p className="text-text-subtle text-sm">{overlay ? 'What you were doing stays as it was.' : 'Sign in to view analytics'}</p>
                </div>
                {notice && <p role="status" className="-mt-4 mb-6 rounded-lg bg-lilac/10 px-4 py-2.5 text-center text-sm font-semibold text-ink">{notice}</p>}

                <form onSubmit={handleLogin} className="space-y-6">
                    <div>
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-text-subtle mb-2">Email</label>
                        <input
                            type="email"
                            required
                            className="w-full bg-bg-deep border border-black/10 rounded-lg px-4 py-3 text-ink focus:border-lilac focus:ring-1 focus:ring-lilac outline-none transition-all"
                            placeholder="admin@mayanov.com"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                        />
                    </div>
                    <div>
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-text-subtle mb-2">Password</label>
                        <input
                            type="password"
                            required
                            autoFocus={!!knownEmail}
                            className="w-full bg-bg-deep border border-black/10 rounded-lg px-4 py-3 text-ink focus:border-lilac focus:ring-1 focus:ring-lilac outline-none transition-all"
                            placeholder="••••••••"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                        />
                    </div>

                    {error && (
                        <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-lg text-red-200 text-[12.5px] text-center">
                            {error}
                        </div>
                    )}

                    <button
                        type="submit"
                        disabled={isLoading}
                        className="w-full py-3 bg-lilac text-white font-bold rounded-lg hover:bg-lilac-dark transition-all transform hover:scale-[1.02] disabled:opacity-50 disabled:scale-100 shadow-lg shadow-lilac/20"
                    >
                        {isLoading ? 'Signing In...' : 'Access Dashboard'}
                    </button>

                    <div className="text-center pt-4">
                        <a href="/" className="text-[12.5px] text-text-subtle hover:text-ink transition-colors">
                            ← Back to Website
                        </a>
                    </div>
                </form>
            </div>
        </div>
    );
};

export default AdminLogin;
