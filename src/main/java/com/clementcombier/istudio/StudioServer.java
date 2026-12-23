package com.clementcombier.istudio;

import com.clementcombier.ipathway.GraphOutput;
import com.clementcombier.ipathway.PathwayCompiler;
import com.clementcombier.ipathway.PathwayDebugger;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import javax.xml.stream.XMLOutputFactory;
import javax.xml.stream.XMLStreamException;
import java.awt.Desktop;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.PrintStream;
import java.io.StringReader;
import java.io.StringWriter;
import java.net.BindException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.StringJoiner;

public final class StudioServer {

    private static final String HOST = System.getenv().getOrDefault("ISTUDIO_HOST", "127.0.0.1");
    private static final int DEFAULT_PORT = 8765;
    private static final int MAX_REQUEST_BYTES = 500_000;

    private StudioServer() {
    }

    public static void main(String[] args) throws IOException {
        int basePort = Integer.parseInt(
                System.getenv().getOrDefault("ISTUDIO_PORT", String.valueOf(DEFAULT_PORT))
        );

        HttpServer server = createServer(basePort);

        server.createContext("/api/status", StudioServer::status);
        server.createContext("/api/compile", StudioServer::compile);
        server.createContext("/api/debug", StudioServer::debug);
        server.createContext("/", StudioServer::asset);
        server.start();

        String url = "http://" + HOST + ":" + server.getAddress().getPort() + "/";
        System.out.println("iStudio at " + url + " (iPathway " + revision() + ")");

        try {
            if (Desktop.isDesktopSupported()
                    && Desktop.getDesktop().isSupported(Desktop.Action.BROWSE)) {
                Desktop.getDesktop().browse(URI.create(url));
            }
        } catch (Exception e) {
            System.out.println("Open this address in your browser: " + url);
        }
    }

    private static HttpServer createServer(int basePort) throws IOException {
        if (basePort < 0 || basePort > 65535) {
            throw new IllegalArgumentException("ISTUDIO_PORT must be between 0 and 65535.");
        }

        int lastPort = Math.min(basePort + 19, 65535);

        for (int port = basePort; port <= lastPort; port++) {
            try {
                return HttpServer.create(new InetSocketAddress(HOST, port), 0);
            } catch (BindException occupied) {
                System.out.println("Port " + port + " is busy.");
            }
        }

        throw new BindException("No free local port between " + basePort + " and " + lastPort);
    }

    private static void status(HttpExchange exchange) throws IOException {
        String response = "{\"ready\":true"
                + ",\"engine\":\"iPathway Java API\""
                + ",\"revision\":" + Json.quote(revision())
                + "}";

        json(exchange, 200, response);
    }

    private static void compile(HttpExchange exchange) throws IOException {
        if (!requirePost(exchange)) {
            return;
        }

        String response;
        int status;

        try {
            var fields = Json.readStrings(body(exchange));
            String source = fields.getOrDefault("source", "");
            var result = PathwayCompiler.compile(source);

            if (result.graph().isEmpty()) {
                status = 422;
                response = diagnosticsJson(result);
            } else {
                status = 200;
                response = compiledGraphJson(result.graph().orElseThrow());
            }
        } catch (IllegalArgumentException e) {
            status = 400;
            response = errorJson(message(e));
        } catch (XMLStreamException e) {
            status = 500;
            response = errorJson("Could not export the compiled graph as XML: " + message(e));
        }

        json(exchange, status, response);
    }

    private static String diagnosticsJson(PathwayCompiler.Result result) {
        var diagnostics = new StringJoiner(",", "[", "]");

        for (var diagnostic : result.diagnostics()) {
            diagnostics.add(
                    "{\"line\":" + diagnostic.line()
                            + ",\"code\":" + Json.quote(diagnostic.code())
                            + ",\"message\":" + Json.quote(diagnostic.message())
                            + "}"
            );
        }

        return "{\"ok\":false,\"diagnostics\":" + diagnostics + "}";
    }

    private static String compiledGraphJson(PathwayCompiler.Graph graph)
            throws XMLStreamException {
        var output = new GraphOutput(graph);
        var nodes = new StringJoiner(",", "[", "]");
        var links = new StringJoiner(",", "[", "]");
        int linkCount = 0;

        for (String id : graph.topologicalOrder()) {
            var node = graph.nodes().get(id);
            String accountability = output.accountabilityOf(id).name();

            nodes.add(
                    "{\"id\":" + Json.quote(node.id())
                            + ",\"kind\":" + Json.quote(node.kind().keyword)
                            + ",\"label\":" + Json.quote(node.label())
                            + ",\"line\":" + node.line()
                            + ",\"accountability\":" + Json.quote(accountability)
                            + "}"
            );

            for (var edge : graph.outgoing().get(id)) {
                links.add(
                        "{\"from\":" + Json.quote(edge.from())
                                + ",\"to\":" + Json.quote(edge.to())
                                + ",\"crossesCeiling\":" + output.crossesCeiling(edge)
                                + "}"
                );
                linkCount++;
            }
        }

        String summary = "Compiled " + graph.nodes().size()
                + " pathway nodes and " + linkCount + " contribution links.";

        return "{\"ok\":true"
                + ",\"nodes\":" + nodes
                + ",\"metadata\":" + MetadataJson.encode(graph.metadata())
                + ",\"links\":" + links
                + ",\"summary\":" + Json.quote(summary)
                + ",\"topology\":" + Json.quote(String.join(", ", graph.topologicalOrder()))
                + ",\"xml\":" + Json.quote(xml(graph))
                + ",\"dot\":" + Json.quote(output.toDot())
                + "}";
    }

    private static void debug(HttpExchange exchange) throws IOException {
        if (!requirePost(exchange)) {
            return;
        }

        String response;
        int status;

        try {
            var fields = Json.readStrings(body(exchange));
            String source = fields.getOrDefault("source", "");
            String command = fields.getOrDefault("command", "");
            var result = PathwayCompiler.compile(source);

            if (result.graph().isEmpty()) {
                status = 422;
                response = errorJson("Compile the pathway successfully before debugging.");
            } else {
                String output = runDebugger(result.graph().orElseThrow(), source, command);
                status = 200;
                response = "{\"ok\":true,\"output\":" + Json.quote(output) + "}";
            }
        } catch (IllegalArgumentException e) {
            status = 400;
            response = errorJson(message(e));
        }

        json(exchange, status, response);
    }

    private static String runDebugger(
            PathwayCompiler.Graph graph,
            String source,
            String command
    ) throws IOException {
        var bytes = new ByteArrayOutputStream();

        try (
                var printer = new PrintStream(bytes, true, StandardCharsets.UTF_8);
                var input = new BufferedReader(new StringReader(command + "\nquit\n"))
        ) {
            var debugger = new PathwayDebugger(graph, source, printer);
            debugger.run(input);
        }

        return bytes.toString(StandardCharsets.UTF_8)
                .replace("ipathway> ", "")
                .strip();
    }

    private static String xml(PathwayCompiler.Graph graph) throws XMLStreamException {
        var text = new StringWriter();
        var writer = XMLOutputFactory.newFactory().createXMLStreamWriter(text);

        try {
            writer.writeStartDocument("UTF-8", "1.0");
            writer.writeStartElement("pathway");
            writer.writeAttribute("version", "1");

            for (var declaration : graph.metadata().declarations().values()) {
                writer.writeStartElement(declaration.kind());
                writer.writeAttribute("id", declaration.id());
                writer.writeAttribute("label", declaration.label());
                writer.writeAttribute("line", Integer.toString(declaration.line()));

                if (!declaration.owner().isEmpty()) {
                    writer.writeAttribute("owner", declaration.owner());
                }

                if (declaration.kind().equals("link")) {
                    String[] endpoints = declaration.id().split("->", 2);
                    writer.writeAttribute("from", endpoints[0]);
                    writer.writeAttribute("to", endpoints[1]);
                }

                for (var attribute : declaration.attributes()) {
                    writer.writeStartElement("attribute");
                    writer.writeAttribute("name", attribute.key());
                    writer.writeCharacters(attribute.value());
                    writer.writeEndElement();
                }

                writer.writeEndElement();
            }

            for (var observation : graph.metadata().observations()) {
                writer.writeEmptyElement("observe");
                writer.writeAttribute("block", observation.block());
                writer.writeAttribute("datasource", observation.datasource());
            }

            writer.writeEndElement();
            writer.writeEndDocument();
            writer.flush();
        } finally {
            writer.close();
        }

        return text.toString();
    }

    private static void asset(HttpExchange exchange) throws IOException {
        String path = exchange.getRequestURI().getPath();
        String resource = path.equals("/") ? "/index.html" : path;

        String contentType = switch (resource) {
            case "/index.html" -> "text/html; charset=utf-8";
            case "/web/ui.js", "/web/state.js", "/web/layout.js", "/web/canvas.js", "/web/viewport.js", "/web/source-edits.js", "/web/model.js", "/web/compiler.js", "/web/inspector.js", "/web/indicators.js", "/web/datasources.js", "/web/documents.js", "/web/app.js" -> "text/javascript; charset=utf-8";
            case "/web/styles.css" -> "text/css; charset=utf-8";
            default -> null;
        };

        if (contentType == null) {
            sendNotFound(exchange);
            return;
        }

        try (InputStream input = StudioServer.class.getResourceAsStream(resource)) {
            if (input == null) {
                sendNotFound(exchange);
                return;
            }

            send(exchange, 200, contentType, input.readAllBytes());
        }
    }

    private static void sendNotFound(HttpExchange exchange) throws IOException {
        try {
            exchange.sendResponseHeaders(404, -1);
        } finally {
            exchange.close();
        }
    }

    private static boolean requirePost(HttpExchange exchange) throws IOException {
        if ("POST".equals(exchange.getRequestMethod())) {
            return true;
        }

        exchange.getResponseHeaders().set("Allow", "POST");
        json(exchange, 405, errorJson("POST required"));
        return false;
    }

    private static String body(HttpExchange exchange) throws IOException {
        byte[] bytes = exchange.getRequestBody().readNBytes(MAX_REQUEST_BYTES + 1);

        if (bytes.length > MAX_REQUEST_BYTES) {
            throw new IllegalArgumentException("Request too large");
        }

        return new String(bytes, StandardCharsets.UTF_8);
    }

    private static void json(HttpExchange exchange, int status, String text)
            throws IOException {
        exchange.getResponseHeaders().set("Cache-Control", "no-store");
        send(exchange, status, "application/json; charset=utf-8",
                text.getBytes(StandardCharsets.UTF_8));
    }

    private static void send(
            HttpExchange exchange,
            int status,
            String contentType,
            byte[] data
    ) throws IOException {
        try {
            exchange.getResponseHeaders().set("Content-Type", contentType);
            exchange.sendResponseHeaders(status, data.length);

            try (OutputStream output = exchange.getResponseBody()) {
                output.write(data);
            }
        } finally {
            exchange.close();
        }
    }

    private static String errorJson(String message) {
        return "{\"ok\":false,\"error\":" + Json.quote(message) + "}";
    }

    private static String message(Exception e) {
        return e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
    }

    private static String revision() {
        try (InputStream input = StudioServer.class.getResourceAsStream(
                "/ipathway-version.properties")) {
            if (input == null) {
                return "local";
            }

            return new String(input.readAllBytes(), StandardCharsets.UTF_8).strip();
        } catch (IOException e) {
            return "unknown";
        }
    }
}