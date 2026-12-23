package com.clementcombier.istudio;

import com.clementcombier.ipathway.PathwayMetadata;
import java.util.StringJoiner;

/** Exposes compiler metadata without flattening repeated properties or inventing values. */
final class MetadataJson {
    private MetadataJson() {}

    static String encode(PathwayMetadata metadata) {
        var declarations = new StringJoiner(",", "[", "]");
        for (var declaration : metadata.declarations().values()) {
            var attributes = new StringJoiner(",", "[", "]");
            for (var attribute : declaration.attributes()) {
                attributes.add("{\"key\":" + Json.quote(attribute.key())
                        + ",\"value\":" + Json.quote(attribute.value())
                        + ",\"line\":" + attribute.line() + "}");
            }
            declarations.add("{\"kind\":" + Json.quote(declaration.kind())
                    + ",\"id\":" + Json.quote(declaration.id())
                    + ",\"label\":" + Json.quote(declaration.label())
                    + ",\"owner\":" + Json.quote(declaration.owner())
                    + ",\"line\":" + declaration.line()
                    + ",\"attributes\":" + attributes + "}");
        }
        var observations = new StringJoiner(",", "[", "]");
        for (var observation : metadata.observations()) {
            observations.add("{\"block\":" + Json.quote(observation.block())
                    + ",\"datasource\":" + Json.quote(observation.datasource())
                    + ",\"line\":" + observation.line() + "}");
        }
        return "{\"version\":1,\"declarations\":" + declarations
                + ",\"observations\":" + observations + "}";
    }
}