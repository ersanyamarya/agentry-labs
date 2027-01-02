/// What the engine knows about one type of record: its box, its parent, the
/// fields it can change and the calls that send and load it. A new type needs
/// one of these and nothing else in the engine.
library;

import 'dart:convert';

import 'package:dio/dio.dart';

/// One page of a list. [nextCursor] is null on the last page.
typedef RecordPage = ({List<Map<String, Object?>> items, String? nextCursor});

/// A record as the store keeps it. It always has `id` and `version`.
Map<String, Object?> recordJson(Object model) =>
    jsonDecode(jsonEncode(model)) as Map<String, Object?>;

class RecordType {
  const RecordType({
    required this.create,
    required this.createFields,
    required this.delete,
    required this.list,
    required this.name,
    required this.update,
    this.parent,
    this.trimmedFields = const {},
  });

  /// The box's name.
  final String name;

  /// The [name] of the type whose records hold these, or null.
  final String? parent;

  /// The fields a `create` takes. Any other field set before the create was
  /// sent follows as an update.
  final Set<String> createFields;

  /// The fields the server trims, so the store holds what the server will.
  final Set<String> trimmedFields;

  /// [parentId] is the parent's server id, here and in the other calls.
  final Future<Map<String, Object?>> Function(
    Map<String, Object?> fields, {
    required Options options,
    String? parentId,
  })
  create;

  /// [fields] holds only the changed ones.
  final Future<Map<String, Object?>> Function(
    String id,
    Map<String, Object?> fields, {
    required Options options,
    required int version,
    String? parentId,
  })
  update;

  final Future<void> Function(String id, {String? parentId, int? version})
  delete;

  final Future<RecordPage> Function({String? cursor, String? parentId}) list;
}
