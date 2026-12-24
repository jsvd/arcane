//! HTTP servers for tools on this machine. They run actions and read files, so
//! neither the network nor a web page open in a browser may reach them.

use std::net::{IpAddr, Ipv4Addr};

use tiny_http::{Header, Request, Response, Server};

/// Listen on a loopback port. Returns the server and the port it got, which
/// matters when `port` is 0.
pub fn bind(port: u16) -> Result<(Server, u16), Box<dyn std::error::Error + Send + Sync>> {
    let server = Server::http((Ipv4Addr::LOCALHOST, port))?;
    let port = server.server_addr().to_ip().map_or(port, |addr| addr.port());
    Ok((server, port))
}

/// Requests from this machine. All others are answered with 403 here.
pub fn requests(server: &Server) -> impl Iterator<Item = Request> + '_ {
    server.incoming_requests().filter_map(|request| {
        match refusal(request.headers()) {
            None => Some(request),
            Some(reason) => {
                let _ = request.respond(Response::from_string(reason).with_status_code(403));
                None
            }
        }
    })
}

/// Browsers send `Origin` when a page calls another site. A page whose domain was
/// pointed at 127.0.0.1 (DNS rebinding) still sends that domain as `Host`.
/// Other clients may leave out either header.
fn refusal(headers: &[Header]) -> Option<&'static str> {
    for header in headers {
        let value = header.value.as_str();
        if header.field.equiv("Host") && !is_loopback(value) {
            return Some("Host is not this machine");
        }
        if header.field.equiv("Origin")
            && !value.split_once("://").is_some_and(|(_, authority)| is_loopback(authority))
        {
            return Some("Origin is not this machine");
        }
    }
    None
}

/// Whether `host` or `host:port` names the loopback interface.
fn is_loopback(authority: &str) -> bool {
    let host = match authority.rsplit_once(':') {
        Some((host, port)) if port.bytes().all(|b| b.is_ascii_digit()) => host,
        _ => authority,
    };
    let ip = host.strip_prefix('[').and_then(|h| h.strip_suffix(']')).unwrap_or(host);
    host.eq_ignore_ascii_case("localhost") || ip.parse::<IpAddr>().is_ok_and(|ip| ip.is_loopback())
}
