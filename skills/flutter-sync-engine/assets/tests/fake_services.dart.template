import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';

/// One request the fake received.
typedef Call = ({
  Map<String, Object?> body,
  String? key,
  String method,
  String path,
  Map<String, String> query,
});

typedef Reply = ({int status, Object? body, Map<String, String> headers});

Reply reply(
  Object? body, {
  int status = 200,
  Map<String, String> headers = const {},
}) => (body: body, headers: headers, status: status);

/// An error as the services send it: the general `code`, the cause in `data`.
Reply failure(int status, String code, [String? cause]) => reply({
  'code': code,
  'data': {'cause': ?cause, 'resource': 'item'},
  'defined': true,
  'message': code,
  'status': status,
}, status: status);

Map<String, Object?> itemJson(
  String id, {
  bool done = false,
  String folderId = 'w1',
  String title = 'Milk',
  int version = 0,
}) => {
  'done': done,
  'folderId': folderId,
  'id': id,
  'title': title,
  'version': version,
};

Map<String, Object?> folderJson(
  String id, {
  String name = 'Home',
  int version = 0,
}) => {'id': id, 'name': name, 'version': version};

/// The server. Each request is answered by [answer], which a test replaces.
/// Throwing [NoAnswer] from it drops the answer.
class FakeServices implements HttpClientAdapter {
  final List<Call> calls = [];

  FutureOr<Reply> Function(Call call) answer = (call) =>
      throw StateError('Unexpected ${call.method} ${call.path}');

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    final bytes = <int>[
      if (requestStream != null)
        await for (final chunk in requestStream) ...chunk,
    ];
    final call = (
      body: bytes.isEmpty
          ? <String, Object?>{}
          : jsonDecode(utf8.decode(bytes)) as Map<String, Object?>,
      key: options.headers['Idempotency-Key'] as String?,
      method: options.method,
      path: options.uri.path,
      query: options.uri.queryParameters,
    );
    calls.add(call);
    final Reply result;
    try {
      result = await answer(call);
    } on NoAnswer {
      throw DioException.connectionError(
        reason: 'dropped',
        requestOptions: options,
      );
    }
    return ResponseBody.fromString(
      result.body is String ? result.body! as String : jsonEncode(result.body),
      result.status,
      headers: {
        Headers.contentTypeHeader: [
          if (result.body is String) 'text/html' else Headers.jsonContentType,
        ],
        for (final entry in result.headers.entries) entry.key: [entry.value],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

class NoAnswer implements Exception;
