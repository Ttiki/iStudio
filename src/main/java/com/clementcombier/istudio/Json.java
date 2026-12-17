package com.clementcombier.istudio;

import java.util.LinkedHashMap;
import java.util.Map;

final class Json {
    private Json() {}
    static Map<String,String> readStrings(String s) {
        var result=new LinkedHashMap<String,String>(); int[] p={0}; skip(s,p); expect(s,p,'{'); skip(s,p);
        while(p[0]<s.length()&&s.charAt(p[0])!='}') { String key=readString(s,p); skip(s,p); expect(s,p,':'); skip(s,p); result.put(key,readString(s,p)); skip(s,p); if(p[0]<s.length()&&s.charAt(p[0])==','){p[0]++;skip(s,p);}else break; }
        return result;
    }
    static String quote(String s) {
        var b=new StringBuilder("\""); for(char c:s.toCharArray()) switch(c) {
            case '"' -> b.append("\\\""); case '\\' -> b.append("\\\\"); case '\n' -> b.append("\\n"); case '\r' -> b.append("\\r"); case '\t' -> b.append("\\t");
            default -> {if(c<32)b.append(String.format("\\u%04x",(int)c));else b.append(c);}
        } return b.append('"').toString();
    }
    private static String readString(String s,int[] p) {
        expect(s,p,'"'); var b=new StringBuilder(); while(p[0]<s.length()) {char c=s.charAt(p[0]++); if(c=='"')return b.toString(); if(c!='\\'){b.append(c);continue;} if(p[0]>=s.length())break; c=s.charAt(p[0]++); switch(c){case '"','\\','/'->b.append(c);case 'b'->b.append('\b');case 'f'->b.append('\f');case 'n'->b.append('\n');case 'r'->b.append('\r');case 't'->b.append('\t');case 'u'->{if(p[0]+4>s.length())throw new IllegalArgumentException("Bad unicode escape");b.append((char)Integer.parseInt(s.substring(p[0],p[0]+4),16));p[0]+=4;}default->throw new IllegalArgumentException("Bad JSON escape");}} throw new IllegalArgumentException("Unclosed JSON string");
    }
    private static void skip(String s,int[] p){while(p[0]<s.length()&&Character.isWhitespace(s.charAt(p[0])))p[0]++;}
    private static void expect(String s,int[] p,char c){if(p[0]>=s.length()||s.charAt(p[0]++)!=c)throw new IllegalArgumentException("Invalid JSON request");}
}
