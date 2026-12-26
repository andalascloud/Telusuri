-- Skrip Flex Output osm2pgsql untuk data indonesia.osm.pbf
-- Mengekstrak POI, Bangunan 3D, Jalan, dan Ruang Hijau ke tabel spatial_features (EPSG:4326)

local spatial_features = osm2pgsql.define_table({
    name = 'spatial_features',
    ids = { type = 'any', type_column = 'osm_type', id_column = 'osm_num_id' },
    columns = {
        { column = 'id', type = 'text' },
        { column = 'osm_id', type = 'text' },
        { column = 'name', type = 'text' },
        { column = 'category', type = 'text' },
        { column = 'subcategory', type = 'text' },
        { column = 'layer', type = 'text' },
        { column = 'geometry_type', type = 'text' },
        { column = 'geom', type = 'geometry', projection = 4326 },
        { column = 'height_meters', type = 'real' },
        { column = 'levels', type = 'integer' },
        { column = 'province', type = 'text' },
        { column = 'city', type = 'text' },
        { column = 'address', type = 'text' },
        { column = 'description', type = 'text' },
        { column = 'tags', type = 'jsonb' },
        { column = 'updated_by', type = 'text' },
        { column = 'updated_at', type = 'timestamptz' }
    }
})

local function classify_category(tags)
    if tags.amenity == 'university' or tags.amenity == 'school' or tags.amenity == 'college' then
        return 'pendidikan', tags.amenity
    elseif tags.amenity == 'hospital' or tags.amenity == 'clinic' or tags.healthcare then
        return 'kesehatan', tags.amenity or tags.healthcare
    elseif tags.railway or tags.aeroway or tags.public_transport then
        return 'transportasi', tags.railway or tags.aeroway or 'transit'
    elseif tags.government or tags.amenity == 'townhall' then
        return 'pemerintah', tags.government or 'pemerintah'
    elseif tags.tourism or tags.historic or tags.leisure == 'stadium' then
        return 'wisata', tags.tourism or tags.historic or 'wisata'
    elseif tags.leisure == 'park' or tags.landuse == 'forest' or tags.landuse == 'grass' then
        return 'ruang_hijau', tags.leisure or tags.landuse
    elseif tags.highway or tags.bridge or tags.harbour then
        return 'infrastruktur', tags.highway or 'infrastruktur'
    elseif tags.building == 'commercial' or tags.building == 'office' or tags.shop then
        return 'komersial', tags.building or 'komersial'
    end
    return nil, nil
end

local function parse_height(tags)
    if tags.height then
        local num = tonumber(string.match(tags.height, '[%d%.]+'))
        if num then return num end
    end
    if tags['building:levels'] then
        local lv = tonumber(tags['building:levels'])
        if lv then return lv * 3.5 end
    end
    return 12.0
end

function osm2pgsql.process_node(object)
    local name = object.tags.name
    if not name then return end
    local cat, subcat = classify_category(object.tags)
    if not cat then return end

    spatial_features:insert({
        id = 'node-' .. tostring(object.id),
        osm_id = 'node/' .. tostring(object.id),
        name = name,
        category = cat,
        subcategory = subcat or 'umum',
        layer = 'poi',
        geometry_type = 'Point',
        geom = object:as_point(),
        height_meters = parse_height(object.tags),
        levels = tonumber(object.tags['building:levels']) or 1,
        province = object.tags['addr:province'] or object.tags['is_in:state'] or 'Indonesia',
        city = object.tags['addr:city'] or 'Nusantara',
        address = object.tags['addr:street'] or '',
        description = object.tags.description or '',
        tags = object.tags,
        updated_by = 'osm2pgsql-import',
        updated_at = os.date('!%Y-%m-%dT%H:%M:%SZ')
    })
end

local road_edges = osm2pgsql.define_table({
    name = 'road_edges',
    ids = { type = 'way', id_column = 'osm_way_id' },
    columns = {
        { column = 'osm_id', type = 'text' },
        { column = 'name', type = 'text' },
        { column = 'highway', type = 'text' },
        { column = 'is_toll', type = 'boolean' },
        { column = 'allow_car', type = 'boolean' },
        { column = 'allow_motorcycle', type = 'boolean' },
        { column = 'allow_walking', type = 'boolean' },
        { column = 'geom', type = 'linestring', projection = 4326 }
    }
})

function osm2pgsql.process_way(object)
    local name = object.tags.name
    if not name and not object.tags.highway then return end

    if object.is_closed and name and (object.tags.building or object.tags.leisure or object.tags.landuse) then
        local cat, subcat = classify_category(object.tags)
        if not cat then cat, subcat = 'komersial', 'bangunan' end
        local layer = (cat == 'ruang_hijau') and 'green_spaces' or 'buildings_3d'
        spatial_features:insert({
            id = 'way-' .. tostring(object.id),
            osm_id = 'way/' .. tostring(object.id),
            name = name,
            category = cat,
            subcategory = subcat or 'bangunan',
            layer = layer,
            geometry_type = 'Polygon',
            geom = object:as_polygon(),
            height_meters = (layer == 'green_spaces') and 0 or parse_height(object.tags),
            levels = tonumber(object.tags['building:levels']) or 2,
            province = object.tags['addr:province'] or 'Indonesia',
            city = object.tags['addr:city'] or 'Nusantara',
            address = object.tags['addr:street'] or '',
            description = object.tags.description or '',
            tags = object.tags,
            updated_by = 'osm2pgsql-import',
            updated_at = os.date('!%Y-%m-%dT%H:%M:%SZ')
        })
    elseif object.tags.natural == 'coastline' then
        spatial_features:insert({
            id = 'coast-' .. tostring(object.id),
            osm_id = 'way/' .. tostring(object.id),
            name = name or 'Garis Pantai Nusantara',
            category = 'infrastruktur',
            subcategory = 'coastline',
            layer = 'coastlines',
            geometry_type = 'LineString',
            geom = object:as_linestring(),
            height_meters = 0,
            levels = 0,
            province = object.tags['addr:province'] or 'Indonesia',
            city = object.tags['addr:city'] or 'Kepulauan Indonesia',
            address = '',
            description = 'Garis pantai presisi OSM untuk zoom 0-22',
            tags = object.tags,
            updated_by = 'osm2pgsql-import',
            updated_at = os.date('!%Y-%m-%dT%H:%M:%SZ')
        })
    elseif object.is_closed and (object.tags.place == 'island' or object.tags.place == 'islet' or object.tags.natural == 'land') then
        spatial_features:insert({
            id = 'island-' .. tostring(object.id),
            osm_id = 'way/' .. tostring(object.id),
            name = name or 'Pulau Nusantara',
            category = 'ruang_hijau',
            subcategory = object.tags.place or 'island',
            layer = 'land_polygons',
            geometry_type = 'Polygon',
            geom = object:as_polygon(),
            height_meters = 0,
            levels = 0,
            province = object.tags['addr:province'] or 'Indonesia',
            city = object.tags['addr:city'] or 'Kepulauan Indonesia',
            address = '',
            description = 'Poligon daratan pulau presisi',
            tags = object.tags,
            updated_by = 'osm2pgsql-import',
            updated_at = os.date('!%Y-%m-%dT%H:%M:%SZ')
        })
    elseif object.tags.highway then
        local hw = object.tags.highway
        local road_name = name or ('Jalan ' .. hw)
        local is_toll = (hw == 'motorway' or hw == 'motorway_link' or object.tags.toll == 'yes')
        local allow_car = (hw ~= 'footway' and hw ~= 'pedestrian' and hw ~= 'steps' and hw ~= 'cycleway')
        local allow_moto = (not is_toll and hw ~= 'footway' and hw ~= 'pedestrian' and hw ~= 'steps')
        local allow_walk = (not is_toll)

        road_edges:insert({
            osm_id = 'way/' .. tostring(object.id),
            name = road_name,
            highway = hw,
            is_toll = is_toll,
            allow_car = allow_car,
            allow_motorcycle = allow_moto,
            allow_walking = allow_walk,
            geom = object:as_linestring()
        })

        if name then
            spatial_features:insert({
                id = 'way-' .. tostring(object.id),
                osm_id = 'way/' .. tostring(object.id),
                name = name,
                category = 'infrastruktur',
                subcategory = hw,
                layer = 'roads',
                geometry_type = 'LineString',
                geom = object:as_linestring(),
                height_meters = 0,
                levels = 0,
                province = object.tags['addr:province'] or 'Indonesia',
                city = object.tags['addr:city'] or 'Nusantara',
                address = '',
                description = '',
                tags = object.tags,
                updated_by = 'osm2pgsql-import',
                updated_at = os.date('!%Y-%m-%dT%H:%M:%SZ')
            })
        end
    end
end
