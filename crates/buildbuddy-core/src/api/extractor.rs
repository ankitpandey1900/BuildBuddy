//! Finds Express, Next.js, FastAPI and Flask routes, plus fetch/axios/SWR calls in the frontend,
//! by reading source text. Only literal route strings count; anything built at runtime is skipped.

use super::model::{ApiEndpoint, ClientApiCall};

/// Deterministic, source-pattern API extraction for supported server frameworks.
/// Supports Express, Next.js (App Router & Pages Router), Flask, and FastAPI.
pub struct ApiExtractor;

impl ApiExtractor {
    pub fn extract(files: &[(String, &str)]) -> Vec<ApiEndpoint> {
        let mut endpoints = Vec::new();
        for (path, content) in files {
            if Self::is_skipped_asset_or_test(path) {
                continue;
            }
            let extension = path.rsplit('.').next().unwrap_or_default();
            match extension {
                "ts" | "tsx" | "js" | "jsx" => {
                    Self::extract_express(path, content, &mut endpoints);
                    Self::extract_nextjs(path, content, &mut endpoints);
                }
                "py" => Self::extract_python(path, content, &mut endpoints),
                _ => {}
            }
        }
        endpoints.sort_by(|a, b| (&a.file_path, a.start_line, &a.method, &a.route)
            .cmp(&(&b.file_path, b.start_line, &b.method, &b.route)));
        endpoints.dedup_by(|a, b| a.file_path == b.file_path && a.start_line == b.start_line && a.method == b.method && a.route == b.route);
        endpoints
    }

    fn is_skipped_asset_or_test(path: &str) -> bool {
        if crate::scanner::ignore::is_test_or_fixture_path(path) {
            return true;
        }
        let normalized = path.replace('\\', "/").to_ascii_lowercase();
        let file_name = normalized.rsplit('/').next().unwrap_or(&normalized);
        normalized.contains("android/app/src/main/assets/")
            || normalized.contains("ios/app/app/public/")
            || file_name == "sw.js"
            || file_name.starts_with("workbox-")
            || file_name.ends_with(".min.js")
            || file_name.ends_with(".min.mjs")
            || file_name.ends_with(".bundle.js")
            || file_name.ends_with(".chunk.js")
    }

    fn is_comment_line(trimmed: &str) -> bool {
        trimmed.starts_with("//") || trimmed.starts_with("/*") || trimmed.starts_with('*') || trimmed.starts_with('#')
    }

    fn extract_nextjs(path: &str, content: &str, output: &mut Vec<ApiEndpoint>) {
        let normalized = path.replace('\\', "/");

        // 1. App Router: .../app/**/route.(ts|js|tsx|jsx)
        if normalized.ends_with("/route.ts")
            || normalized.ends_with("/route.js")
            || normalized.ends_with("/route.tsx")
            || normalized.ends_with("/route.jsx")
            || normalized == "route.ts"
            || normalized == "route.js"
        {
            let route = if let Some(app_idx) = normalized.find("/app/") {
                let after_app = &normalized[app_idx + "/app/".len()..];
                let without_route = if let Some(idx) = after_app.rfind("/route.") {
                    &after_app[..idx]
                } else {
                    ""
                };
                // Next.js App Router route groups like `(dashboard)` do not appear in the URL path.
                let segments: Vec<&str> = without_route
                    .split('/')
                    .filter(|seg| !seg.is_empty() && !(seg.starts_with('(') && seg.ends_with(')')))
                    .collect();
                if segments.is_empty() {
                    "/".to_string()
                } else {
                    format!("/{}", segments.join("/"))
                }
            } else if let Some(api_idx) = normalized.find("api/") {
                let after_api = &normalized[api_idx..];
                let without_route = if let Some(idx) = after_api.rfind("/route.") {
                    &after_api[..idx]
                } else {
                    ""
                };
                format!("/{}", without_route.trim_start_matches('/'))
            } else {
                "/api".to_string()
            };

            for (index, line) in content.lines().enumerate() {
                let trimmed = line.trim();
                if Self::is_comment_line(trimmed) {
                    continue;
                }
                for method in ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] {
                    let fn_needle = format!("export async function {}", method);
                    let sync_needle = format!("export function {}", method);
                    let const_needle = format!("export const {} =", method);
                    let const_space_needle = format!("export const {}=", method);
                    let let_needle = format!("export let {} =", method);
                    let destructured = Self::line_exports_destructured_method(trimmed, method);
                    if trimmed.starts_with(&fn_needle)
                        || trimmed.starts_with(&sync_needle)
                        || trimmed.starts_with(&const_needle)
                        || trimmed.starts_with(&const_space_needle)
                        || trimmed.starts_with(&let_needle)
                        || destructured
                    {
                        output.push(ApiEndpoint {
                            framework: "Next.js (App Router)".to_string(),
                            method: method.to_string(),
                            route: route.clone(),
                            controller_name: Some(format!("{} handler", method)),
                            file_path: path.to_string(),
                            start_line: (index + 1) as i64,
                            end_line: (index + 1) as i64,
                            snippet: trimmed.to_string(),
                            confidence: "confirmed".to_string(),
                        });
                    }
                }
            }
        }
        // 2. Pages Router: .../pages/api/**/*.ts|js
        else if normalized.contains("/pages/api/") || normalized.starts_with("pages/api/") {
            let after_api = if let Some(idx) = normalized.find("/pages/api/") {
                &normalized[idx + "/pages/api/".len()..]
            } else if let Some(stripped) = normalized.strip_prefix("pages/api/") {
                stripped
            } else {
                ""
            };

            let without_ext = after_api.split('.').next().unwrap_or(after_api);
            let route = if without_ext == "index" || without_ext.is_empty() {
                "/api".to_string()
            } else {
                format!("/api/{}", without_ext)
            };

            let mut found_export = false;
            for (index, line) in content.lines().enumerate() {
                let trimmed = line.trim();
                if trimmed.starts_with("export default") {
                    found_export = true;
                    output.push(ApiEndpoint {
                        framework: "Next.js (Pages Router)".to_string(),
                        method: "ALL".to_string(),
                        route: route.clone(),
                        controller_name: Some("default handler".to_string()),
                        file_path: path.to_string(),
                        start_line: (index + 1) as i64,
                        end_line: (index + 1) as i64,
                        snippet: trimmed.to_string(),
                        confidence: "confirmed".to_string(),
                    });
                    break;
                }
            }
            if !found_export {
                output.push(ApiEndpoint {
                    framework: "Next.js (Pages Router)".to_string(),
                    method: "ALL".to_string(),
                    route,
                    controller_name: None,
                    file_path: path.to_string(),
                    start_line: 1,
                    end_line: 1,
                    snippet: "API Route".to_string(),
                    confidence: "static".to_string(),
                });
            }
        }
    }

    fn extract_express(path: &str, content: &str, output: &mut Vec<ApiEndpoint>) {
        for (index, line) in content.lines().enumerate() {
            let trimmed = line.trim();
            if Self::is_comment_line(trimmed) {
                continue;
            }
            for method in ["get", "post", "put", "patch", "delete", "head", "options"] {
                let needle = format!(".{}(", method);
                let Some(pos) = trimmed.find(&needle) else { continue };
                let receiver = trimmed[..pos].trim_end();
                if !Self::is_express_router_receiver(receiver) {
                    continue;
                }
                let args = &trimmed[pos + needle.len()..];
                let (route, controller_name) = if let Some(chained_route) = Self::extract_chained_route(receiver) {
                    let handler = Self::express_direct_handler(args);
                    (chained_route, handler)
                } else {
                    let Some(route) = Self::literal_argument(args) else { continue };
                    (route, Self::express_handler(args))
                };
                // Express/Hono/Fastify route definitions always specify a path starting with '/' or wildcard '*'.
                // This prevents false positives on map/formData/header/cookie getters like formData.get("name").
                if !route.starts_with('/') && route != "*" {
                    continue;
                }
                output.push(ApiEndpoint {
                    framework: "Express".to_string(),
                    method: method.to_ascii_uppercase(),
                    route,
                    controller_name,
                    file_path: path.to_string(),
                    start_line: (index + 1) as i64,
                    end_line: (index + 1) as i64,
                    snippet: trimmed.to_string(),
                    confidence: "static".to_string(),
                });
            }
        }
    }

    fn is_express_router_receiver(before_dot: &str) -> bool {
        if before_dot.is_empty() {
            return false;
        }
        if before_dot.ends_with(')') {
            // Allow express() or chained router.route('/path') but reject headers().get(), cookies().get(), etc.
            let lower = before_dot.to_ascii_lowercase();
            return lower.ends_with("express()") || lower.contains(".route(");
        }
        let ident: String = before_dot
            .chars()
            .rev()
            .take_while(|c| c.is_ascii_alphanumeric() || *c == '_')
            .collect::<String>()
            .chars()
            .rev()
            .collect();
        if ident.is_empty() {
            return false;
        }
        let lower = ident.to_ascii_lowercase();
        if matches!(
            lower.as_str(),
            "formdata"
                | "searchparams"
                | "headers"
                | "cookies"
                | "caches"
                | "cache"
                | "map"
                | "set"
                | "store"
                | "storage"
                | "localstorage"
                | "sessionstorage"
                | "config"
                | "params"
                | "query"
                | "req"
                | "request"
                | "axios"
                | "apiclient"
                | "client"
                | "fetch"
        ) {
            return false;
        }
        lower == "app"
            || lower == "router"
            || lower == "route"
            || lower == "server"
            || lower == "api"
            || lower.ends_with("router")
            || lower.ends_with("app")
            || lower.ends_with("server")
    }

    fn extract_python(path: &str, content: &str, output: &mut Vec<ApiEndpoint>) {
        let lines: Vec<&str> = content.lines().collect();
        for (index, line) in lines.iter().enumerate() {
            let trimmed = line.trim();
            if !trimmed.starts_with('@') {
                continue;
            }
            let Some(rest_at) = trimmed.strip_prefix('@') else { continue };
            let Some((receiver_method, args)) = rest_at.split_once('(') else { continue };
            let Some((receiver, decorator_method)) = receiver_method.rsplit_once('.') else { continue };
            let recv_lower = receiver.trim().to_ascii_lowercase();
            let valid_python_receiver = recv_lower == "app"
                || recv_lower == "router"
                || recv_lower == "bp"
                || recv_lower == "blueprint"
                || recv_lower.ends_with("_router")
                || recv_lower.ends_with("router")
                || recv_lower.ends_with("_bp")
                || recv_lower.ends_with("blueprint")
                || recv_lower.ends_with("_api")
                || recv_lower.ends_with("_app");
            if !valid_python_receiver {
                continue;
            }

            let (framework, methods) = if decorator_method == "route" {
                let parsed = Self::extract_flask_methods(args);
                ("Flask", parsed)
            } else if matches!(decorator_method, "get" | "post" | "put" | "patch" | "delete" | "head" | "options") {
                let fw = if recv_lower.contains("bp") || recv_lower.contains("blueprint") {
                    "Flask"
                } else {
                    "FastAPI"
                };
                (fw, vec![decorator_method.to_ascii_uppercase()])
            } else {
                continue;
            };

            let Some(route) = Self::literal_argument(args) else { continue };
            let controller_name = lines[index + 1..].iter().find_map(|next| {
                let next = next.trim();
                next.strip_prefix("def ").or_else(|| next.strip_prefix("async def "))
                    .and_then(|definition| definition.split('(').next())
                    .map(str::to_string)
            });
            for method in methods {
                output.push(ApiEndpoint {
                    framework: framework.to_string(),
                    method,
                    route: route.clone(),
                    controller_name: controller_name.clone(),
                    file_path: path.to_string(),
                    start_line: (index + 1) as i64,
                    end_line: (index + 1) as i64,
                    snippet: trimmed.to_string(),
                    confidence: "static".to_string(),
                });
            }
        }
    }

    fn extract_flask_methods(args: &str) -> Vec<String> {
        let upper = args.to_ascii_uppercase();
        if let Some(idx) = upper.find("METHODS") {
            let after = &upper[idx + "METHODS".len()..];
            if let (Some(open), Some(close)) = (after.find('['), after.find(']')) {
                let slice = &after[open + 1..close];
                let list: Vec<String> = slice
                    .split(',')
                    .map(|s| s.trim().trim_matches(|c| c == '\'' || c == '"').to_string())
                    .filter(|m| matches!(m.as_str(), "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS"))
                    .collect();
                if !list.is_empty() {
                    return list;
                }
            }
        }
        vec!["GET".to_string()]
    }

    fn line_exports_destructured_method(trimmed: &str, method: &str) -> bool {
        if !(trimmed.starts_with("export const {")
            || trimmed.starts_with("export let {")
            || trimmed.starts_with("export {"))
        {
            return false;
        }
        let Some(open) = trimmed.find('{') else { return false };
        let Some(close_rel) = trimmed[open + 1..].find('}') else { return false };
        let inside = &trimmed[open + 1..open + 1 + close_rel];
        inside.split(',').any(|token| {
            let part = token.trim();
            part == method
                || part.split(':').next().map(str::trim) == Some(method)
                || part.split(" as ").last().map(str::trim) == Some(method)
        })
    }

    pub fn extract_client_calls(files: &[(String, &str)]) -> Vec<ClientApiCall> {
        let mut calls = Vec::new();
        for (path, content) in files {
            if Self::is_skipped_asset_or_test(path) {
                continue;
            }
            let normalized = path.replace('\\', "/");
            // Skip route definitions themselves so we only get callers
            if normalized.ends_with("/route.ts")
                || normalized.ends_with("/route.js")
                || normalized.ends_with("/route.tsx")
                || normalized.ends_with("/route.jsx")
                || normalized.contains("/pages/api/")
                || normalized.contains("/app/api/")
            {
                continue;
            }

            let ext = normalized.rsplit('.').next().unwrap_or_default();
            if !matches!(ext, "ts" | "tsx" | "js" | "jsx" | "vue" | "svelte" | "py") {
                continue;
            }

            for (index, line) in content.lines().enumerate() {
                let trimmed = line.trim();
                // Every pattern below needs a quoted URL starting with "/", so most lines can
                // be skipped before building the per-pattern needles.
                if !(trimmed.contains("'/") || trimmed.contains("\"/") || trimmed.contains("`/")) {
                    continue;
                }
                if Self::is_comment_line(trimmed) {
                    continue;
                }
                let line_num = (index + 1) as i64;

                // 1. fetch("...", ...) or fetch('...', ...) or fetch(`...`, ...)
                if let Some(pos) = Self::find_call_site(trimmed, "fetch(") {
                    let after = &trimmed[pos + 6..];
                    if let Some(route) = Self::extract_url_literal(after) {
                        if route.starts_with("/api") || route.starts_with('/') {
                            let upper = trimmed.to_uppercase();
                            let method = if upper.contains("METHOD: 'POST'")
                                || upper.contains("METHOD: \"POST\"")
                                || upper.contains("METHOD:'POST'")
                            {
                                Some("POST".to_string())
                            } else if upper.contains("METHOD: 'DELETE'")
                                || upper.contains("METHOD: \"DELETE\"")
                            {
                                Some("DELETE".to_string())
                            } else if upper.contains("METHOD: 'PUT'")
                                || upper.contains("METHOD: \"PUT\"")
                            {
                                Some("PUT".to_string())
                            } else if upper.contains("METHOD: 'PATCH'")
                                || upper.contains("METHOD: \"PATCH\"")
                            {
                                Some("PATCH".to_string())
                            } else {
                                Some("GET".to_string())
                            };
                            calls.push(ClientApiCall {
                                caller_file: path.clone(),
                                line_number: line_num,
                                route,
                                method,
                                snippet: trimmed.to_string(),
                            });
                        }
                    }
                }
                // 2. axios.get / post / put / delete / patch
                for verb in ["get", "post", "put", "delete", "patch"] {
                    let needle = format!("axios.{}(", verb);
                    if let Some(pos) = trimmed.find(&needle) {
                        let after = &trimmed[pos + needle.len()..];
                        if let Some(route) = Self::extract_url_literal(after) {
                            if route.starts_with("/api") || route.starts_with('/') {
                                calls.push(ClientApiCall {
                                    caller_file: path.clone(),
                                    line_number: line_num,
                                    route,
                                    method: Some(verb.to_ascii_uppercase()),
                                    snippet: trimmed.to_string(),
                                });
                            }
                        }
                    }
                }
                // 3. apiClient / api.get / post
                for prefix in ["apiClient.", "api.", "client."] {
                    for verb in ["get", "post", "put", "delete", "patch"] {
                        let needle = format!("{}{}(", prefix, verb);
                        if let Some(pos) = trimmed.find(&needle) {
                            let after = &trimmed[pos + needle.len()..];
                            if let Some(route) = Self::extract_url_literal(after) {
                                if route.starts_with("/api") || route.starts_with('/') {
                                    calls.push(ClientApiCall {
                                        caller_file: path.clone(),
                                        line_number: line_num,
                                        route,
                                        method: Some(verb.to_ascii_uppercase()),
                                        snippet: trimmed.to_string(),
                                    });
                                }
                            }
                        }
                    }
                }
                // 4. useSWR / useQuery
                if let Some(pos) = trimmed.find("useSWR(") {
                    let after = &trimmed[pos + 7..];
                    if let Some(route) = Self::extract_url_literal(after) {
                        if route.starts_with("/api") || route.starts_with('/') {
                            calls.push(ClientApiCall {
                                caller_file: path.clone(),
                                line_number: line_num,
                                route,
                                method: Some("GET".to_string()),
                                snippet: trimmed.to_string(),
                            });
                        }
                    }
                }
            }
        }
        calls
    }

    fn extract_chained_route(before_dot: &str) -> Option<String> {
        let idx = before_dot.rfind(".route(")?;
        let after = &before_dot[idx + ".route(".len()..];
        Self::literal_argument(after)
    }

    fn express_direct_handler(args: &str) -> Option<String> {
        let trimmed = args.trim_start();
        if trimmed.starts_with("(") || trimmed.starts_with("async (") || trimmed.contains("=>") {
            return None;
        }
        let name: String = trimmed.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '.').collect();
        (!name.is_empty()).then_some(name)
    }

    fn find_call_site(line: &str, needle: &str) -> Option<usize> {
        let mut offset = 0;
        while let Some(pos) = line[offset..].find(needle) {
            let abs = offset + pos;
            let prev = if abs > 0 { line[..abs].chars().next_back() } else { None };
            if prev.map_or(true, |c| !c.is_ascii_alphanumeric() && c != '_') {
                return Some(abs);
            }
            offset = abs + needle.len();
        }
        None
    }

    fn extract_url_literal(input: &str) -> Option<String> {
        let trimmed = input.trim_start();
        let quote = trimmed.chars().next()?;
        if quote != '\'' && quote != '"' && quote != '`' {
            return None;
        }
        let rest = &trimmed[1..];
        let end = rest.find(quote)?;
        let mut raw = rest[..end].to_string();
        if let Some(idx) = raw.find("${") {
            raw = raw[..idx].trim_end_matches('/').to_string();
        }
        if let Some(idx) = raw.find('?') {
            raw = raw[..idx].to_string();
        }
        if raw.is_empty() {
            None
        } else {
            Some(raw)
        }
    }

    fn literal_argument(input: &str) -> Option<String> {
        let value = input.trim_start();
        let quote = value.chars().next()?;
        if quote != '\'' && quote != '"' { return None; }
        let end = value[1..].find(quote)? + 1;
        Some(value[1..end].to_string())
    }

    fn express_handler(args: &str) -> Option<String> {
        let after_route = args.split_once(',')?.1.trim_start();
        if after_route.starts_with("(") || after_route.starts_with("async (") || after_route.contains("=>") {
            return None;
        }
        let name: String = after_route.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '.').collect();
        (!name.is_empty()).then_some(name)
    }
}

#[cfg(test)]
mod tests {
    use super::ApiExtractor;

    #[test]
    fn extracts_supported_literal_routes_with_provenance() {
        let endpoints = ApiExtractor::extract(&[
            ("server.ts".to_string(), "app.get('/health', healthHandler);\napp.post('/users', (req, res) => res.sendStatus(201));"),
            ("routes.py".to_string(), "@router.get(\"/users\")\ndef list_users():\n    return []\n\n@app.route('/')\ndef index():\n    return 'ok'"),
            ("apps/web/src/app/api/strikes/route.ts".to_string(), "export async function GET(req: Request) {\n  return Response.json([]);\n}\n\nexport async function POST(req: Request) {\n  return Response.json({});\n}"),
            ("pages/api/checkout.ts".to_string(), "export default function handler(req, res) {\n  res.json({ ok: true });\n}"),
        ]);
        assert_eq!(endpoints.len(), 7);
        assert!(endpoints.iter().any(|e| e.framework == "Express" && e.method == "GET" && e.route == "/health"));
        assert!(endpoints.iter().any(|e| e.framework == "FastAPI" && e.route == "/users" && e.controller_name.as_deref() == Some("list_users")));
        assert!(endpoints.iter().any(|e| e.framework == "Next.js (App Router)" && e.method == "GET" && e.route == "/api/strikes"));
        assert!(endpoints.iter().any(|e| e.framework == "Next.js (App Router)" && e.method == "POST" && e.route == "/api/strikes"));
        assert!(endpoints.iter().any(|e| e.framework == "Next.js (Pages Router)" && e.route == "/api/checkout"));
    }

    #[test]
    fn extracts_client_calls_from_frontend_components() {
        let calls = ApiExtractor::extract_client_calls(&[
            ("apps/web/src/components/LoginForm.tsx".to_string(), "const res = await fetch('/api/auth/login', { method: 'POST' });"),
            ("apps/web/src/components/UserList.tsx".to_string(), "const { data } = useSWR('/api/users', fetcher);"),
            ("apps/web/src/components/DeletePost.tsx".to_string(), "await axios.delete(`/api/posts/${id}`);"),
        ]);
        assert_eq!(calls.len(), 3);
        assert!(calls.iter().any(|c| c.caller_file == "apps/web/src/components/LoginForm.tsx" && c.route == "/api/auth/login" && c.method.as_deref() == Some("POST")));
        assert!(calls.iter().any(|c| c.caller_file == "apps/web/src/components/UserList.tsx" && c.route == "/api/users" && c.method.as_deref() == Some("GET")));
        assert!(calls.iter().any(|c| c.caller_file == "apps/web/src/components/DeletePost.tsx" && c.route == "/api/posts" && c.method.as_deref() == Some("DELETE")));
    }

    #[test]
    fn ignores_non_http_getters_and_bundled_sw_assets() {
        let endpoints = ApiExtractor::extract(&[
            ("src/app/actions/contact.ts".to_string(), "const name = formData.get('name');\nconst email = formData.get('email');\nconst nonce = headers().get('x-nonce');\nconst err = searchParams.get('error');\n// app.get('/commented-out', handler);\nconst setting = app.get('trust proxy');"),
            ("public/sw.js".to_string(), "const accept = caches.get('accept');"),
            ("android/app/src/main/assets/public/sw.js".to_string(), "app.get('/bundled', handler);"),
            ("src/server.ts".to_string(), "router.route('/orders').get(listOrders);"),
        ]);
        assert_eq!(endpoints.len(), 1);
        assert_eq!(endpoints[0].route, "/orders");
        assert_eq!(endpoints[0].controller_name.as_deref(), Some("listOrders"));
    }

    #[test]
    fn extracts_nextjs_destructured_handlers_route_groups_and_flask_methods() {
        let endpoints = ApiExtractor::extract(&[
            (
                "src/app/(auth)/api/auth/[...better-auth]/route.ts".to_string(),
                "export const { POST, GET } = toNextJsHandler(auth);",
            ),
            (
                "src/orders_bp.py".to_string(),
                "@orders_bp.route('/orders', methods=['POST', 'DELETE'])\ndef manage_orders():\n    pass",
            ),
        ]);
        assert!(endpoints.iter().any(|e| e.framework == "Next.js (App Router)" && e.method == "GET" && e.route == "/api/auth/[...better-auth]"));
        assert!(endpoints.iter().any(|e| e.framework == "Next.js (App Router)" && e.method == "POST" && e.route == "/api/auth/[...better-auth]"));
        assert!(endpoints.iter().any(|e| e.framework == "Flask" && e.method == "POST" && e.route == "/orders"));
        assert!(endpoints.iter().any(|e| e.framework == "Flask" && e.method == "DELETE" && e.route == "/orders"));
    }
}
