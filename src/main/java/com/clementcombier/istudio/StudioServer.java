package com.clementcombier.istudio;

import com.clementcombier.ipathway.PathwayCompiler;
import com.clementcombier.ipathway.PathwayDebugger;
import com.clementcombier.ipathway.PathwayMetadata;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import javax.xml.stream.XMLOutputFactory;
import java.io.*;
import java.awt.Desktop;
import java.net.BindException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.*;

public final class StudioServer {
    private StudioServer() {}
    public static void main(String[] args) throws Exception {
        int basePort=Integer.parseInt(System.getenv().getOrDefault("ISTUDIO_PORT","8765"));
        HttpServer server=null; int port=basePort;
        for(;port<basePort+20;port++) try { server=HttpServer.create(new InetSocketAddress("127.0.0.1",port),0); break; }
        catch(BindException occupied) { System.out.println("Port "+port+" is busy; trying the next local port."); }
        if(server==null) throw new BindException("No free local port in range "+basePort+"–"+(basePort+19));
        server.createContext("/api/status",x->json(x,200,"{\"ready\":true,\"engine\":\"iPathway Java API\",\"revision\":"+Json.quote(revision())+"}"));
        server.createContext("/api/compile",StudioServer::compile); server.createContext("/api/debug",StudioServer::debug); server.createContext("/",StudioServer::asset);
        server.start(); String url="http://127.0.0.1:"+port+"/"; System.out.println("iStudio at "+url+" (iPathway "+revision()+")");
        try { if(Desktop.isDesktopSupported()&&Desktop.getDesktop().isSupported(Desktop.Action.BROWSE)) Desktop.getDesktop().browse(URI.create(url)); }
        catch(Exception e) { System.out.println("Open this address in your browser: "+url); }
    }
    private static void compile(HttpExchange x)throws IOException {
        if(!x.getRequestMethod().equals("POST")){json(x,405,"{\"error\":\"POST required\"}");return;}
        try {
            String source=Json.readStrings(body(x)).getOrDefault("source",""); var result=PathwayCompiler.compile(source);
            if(result.graph().isEmpty()) {
                String ds=result.diagnostics().stream().map(d->"{\"line\":"+d.line()+",\"code\":"+Json.quote(d.code())+",\"message\":"+Json.quote(d.message())+"}").reduce((a,b)->a+","+b).orElse("");
                json(x,422,"{\"ok\":false,\"diagnostics\":["+ds+"]}");return;
            }
            var g=result.graph().orElseThrow();
            String ns=g.nodes().values().stream().map(n->"{\"id\":"+Json.quote(n.id())+",\"kind\":"+Json.quote(n.kind().keyword)+",\"label\":"+Json.quote(n.label())+",\"line\":"+n.line()+"}").reduce((a,b)->a+","+b).orElse("");
            String es=g.topologicalOrder().stream().flatMap(id->g.outgoing().get(id).stream()).map(e->"{\"from\":"+Json.quote(e.from())+",\"to\":"+Json.quote(e.to())+"}").reduce((a,b)->a+","+b).orElse("");
            String summary="Compiled "+g.nodes().size()+" pathway nodes and "+g.outgoing().values().stream().mapToInt(List::size).sum()+" contribution links.";
            json(x,200,"{\"ok\":true,\"nodes\":["+ns+"],\"links\":["+es+"],\"summary\":"+Json.quote(summary)+",\"topology\":"+Json.quote(String.join(", ",g.topologicalOrder()))+",\"xml\":"+Json.quote(xml(g))+",\"dot\":"+Json.quote(dot(g))+"}");
        }catch(Exception e){json(x,400,"{\"ok\":false,\"error\":"+Json.quote(message(e))+"}");}
    }
    private static void debug(HttpExchange x)throws IOException {
        if(!x.getRequestMethod().equals("POST")){json(x,405,"{\"error\":\"POST required\"}");return;}
        try {
            var fields=Json.readStrings(body(x));String source=fields.getOrDefault("source","");String command=fields.getOrDefault("command","");var result=PathwayCompiler.compile(source);
            if(result.graph().isEmpty()){json(x,422,"{\"ok\":false,\"error\":\"Compile the pathway successfully before debugging.\"}");return;}
            var bytes=new ByteArrayOutputStream();var debugger=new PathwayDebugger(result.graph().orElseThrow(),source,new PrintStream(bytes,true,StandardCharsets.UTF_8));
            debugger.run(new BufferedReader(new StringReader(command+"\nquit\n")));
            json(x,200,"{\"ok\":true,\"output\":"+Json.quote(bytes.toString(StandardCharsets.UTF_8).replace("ipathway> ","").strip())+"}");
        }catch(Exception e){json(x,400,"{\"ok\":false,\"error\":"+Json.quote(message(e))+"}");}
    }
    private static String xml(PathwayCompiler.Graph g)throws Exception {
        var out=new StringWriter();var w=XMLOutputFactory.newFactory().createXMLStreamWriter(out);w.writeStartDocument("UTF-8","1.0");w.writeStartElement("pathway");w.writeAttribute("version","1");PathwayMetadata md=g.metadata();
        for(var d:md.declarations().values()){w.writeStartElement(d.kind());w.writeAttribute("id",d.id());w.writeAttribute("label",d.label());w.writeAttribute("line",Integer.toString(d.line()));if(!d.owner().isEmpty())w.writeAttribute("owner",d.owner());if(d.kind().equals("link")){var ends=d.id().split("->",2);w.writeAttribute("from",ends[0]);w.writeAttribute("to",ends[1]);}for(var a:d.attributes()){w.writeStartElement("attribute");w.writeAttribute("name",a.key());w.writeCharacters(a.value());w.writeEndElement();}w.writeEndElement();}
        for(var o:md.observations()){w.writeEmptyElement("observe");w.writeAttribute("block",o.block());w.writeAttribute("datasource",o.datasource());}w.writeEndElement();w.writeEndDocument();w.close();return out.toString();
    }
    private static String dot(PathwayCompiler.Graph g){var b=new StringBuilder("digraph pathway {\n");for(String id:g.topologicalOrder()){var n=g.nodes().get(id);b.append("  ").append(Json.quote(id)).append(" [label=").append(Json.quote(n.label())).append("];\n");for(var e:g.outgoing().get(id))b.append("  ").append(Json.quote(e.from())).append(" -> ").append(Json.quote(e.to())).append(";\n");}return b.append("}\n").toString();}
    private static void asset(HttpExchange x)throws IOException {String p=x.getRequestURI().getPath();String name=p.equals("/")?"index.html":p.substring(1);if(!name.matches("(?:index\\.html|web/(?:app\\.js|styles\\.css))")){x.sendResponseHeaders(404,-1);x.close();return;}try(var in=StudioServer.class.getResourceAsStream("/"+name)){if(in==null){x.sendResponseHeaders(404,-1);x.close();return;}byte[] b=in.readAllBytes();String type=name.endsWith(".html")?"text/html; charset=utf-8":name.endsWith(".css")?"text/css; charset=utf-8":"text/javascript; charset=utf-8";x.getResponseHeaders().set("Content-Type",type);x.sendResponseHeaders(200,b.length);try(var out=x.getResponseBody()){out.write(b);}}}
    private static String body(HttpExchange x)throws IOException{byte[] b=x.getRequestBody().readNBytes(500001);if(b.length>500000)throw new IllegalArgumentException("Request too large");return new String(b,StandardCharsets.UTF_8);}
    private static void json(HttpExchange x,int status,String text)throws IOException{byte[] b=text.getBytes(StandardCharsets.UTF_8);x.getResponseHeaders().set("Content-Type","application/json; charset=utf-8");x.getResponseHeaders().set("Cache-Control","no-store");x.sendResponseHeaders(status,b.length);x.getResponseBody().write(b);x.close();}
    private static String message(Exception e){return e.getMessage()==null?e.getClass().getSimpleName():e.getMessage();}
    private static String revision(){try(var in=StudioServer.class.getResourceAsStream("/ipathway-version.properties")){if(in==null)return "local";return new String(in.readAllBytes(),StandardCharsets.UTF_8).strip();}catch(IOException e){return "unknown";}}
}
