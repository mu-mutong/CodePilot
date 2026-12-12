import "./index.css";
import "./userWorker";

import * as monaco from "monaco-editor";
import React, {
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import ReactDOM from "react-dom/client";
import {
    BrowserRouter,
    Navigate,
    Route,
    Routes,
    useLocation,
} from "react-router-dom";

import { authRefresh } from "./api/api";
import { connectSocket } from "./api/socket";
import { Loader } from "./components/loader";
import { AuthContext, SocketContext } from "./context";
import { LangProvider } from "./i18n";
import { AnalyzePage } from "./routes/analyze-page";
import { HomePage } from "./routes/home-page";
import { LoginPage } from "./routes/login-page";
import { ResponsePage } from "./routes/response-page";
import { SummaryPage } from "./routes/summary-page";

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("[index.html] missing root element");
const root = ReactDOM.createRoot(rootEl);

function RequireAuth({
    children,
    role,
}: {
    children: JSX.Element;
    role: "any" | "user" | "admin";
}) {
    const [loading, setLoading] = useState(true);
    let { context, setContext } = useContext(AuthContext);
    let { socket, setSocket } = useContext(SocketContext);
    let location = useLocation();

    /* 已有连接就复用，避免每次刷新 token 都换一条 socket，
       导致正在生成的回答收不到回包 */
    const socketRef = useRef<any>(null);
    useEffect(() => {
        socketRef.current = socket;
    }, [socket]);

    const verifyUser = useCallback(() => {
        setLoading(true);

        authRefresh()
            .then(async (response) => {
                if (response.ok) {
                    const data = await response.json();

                    setContext({ token: data.token, user: data.user });

                    if (!socketRef.current) {
                        const next = connectSocket(data.token);
                        socketRef.current = next;
                        setSocket(next);
                    }
                } else {
                    // logError(response.toString());
                }

                setLoading(false);
            })
            .catch((error) => {
                // logError(error.toString());
                setLoading(false);
            });

        setTimeout(verifyUser, 60 * 5 * 1000);
    }, [setContext, setSocket]);

    useEffect(() => {
        verifyUser();
    }, [verifyUser]);

    if (loading && !context?.token) return <Loader />;
    else if (!context?.token) {
        return <Navigate to="/login" state={{ from: location }} replace />;
    } else return children;
}

const initializeMonacoTheme = () => {
    monaco.editor.defineTheme("warm-light", {
        base: "vs",
        inherit: true,
        rules: [
            { background: "FFFDF5", token: "" }
        ],
        colors: {
            "editor.background": "#FFFDF5",
            "editor.lineHighlightBackground": "#F2EFE5",
        },
    });
    monaco.editor.setTheme("warm-light");
};

function App() {
    const [context, setContext] = useState(null);
    const [socket, setSocket] = useState(null);
    const contextVal = useMemo(
        () => ({ context: context, setContext: setContext }),
        [context]
    ) as any;

    const socketVal = useMemo(
        () => ({ socket: socket, setSocket: setSocket }),
        [socket]
    ) as any;

    initializeMonacoTheme();

    return (
        <LangProvider>
            <SocketContext.Provider value={socketVal}>
                <AuthContext.Provider value={contextVal}>
                    <BrowserRouter>
                        <Routes>
                            <Route path="/login" element={<LoginPage />} />

                            <Route
                                path="/"
                                element={
                                    <RequireAuth role="any">
                                        <HomePage />
                                    </RequireAuth>
                                }
                            />

                            <Route
                                path="/analyze"
                                element={
                                    <RequireAuth role="admin">
                                        <AnalyzePage />
                                    </RequireAuth>
                                }
                            />
                            <Route
                                path="/summary"
                                element={
                                    <RequireAuth role="admin">
                                        <SummaryPage />
                                    </RequireAuth>
                                }
                            />
                            <Route
                                path="/response/:id"
                                element={
                                    <RequireAuth role="admin">
                                        <ResponsePage />
                                    </RequireAuth>
                                }
                            />
                        </Routes>
                    </BrowserRouter>
                </AuthContext.Provider>
            </SocketContext.Provider>
        </LangProvider>
    );
}

root.render(<App />);
