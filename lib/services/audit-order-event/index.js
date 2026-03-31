const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, PutCommand } = require('@aws-sdk/lib-dynamodb');

const ddbClient = new DynamoDBClient({});
const docClient = DynamoDBDocumentClient.from(ddbClient);

const ORDER_EVENTS_TABLE_NAME = process.env.ORDER_EVENTS_TABLE_NAME;

exports.handler = async (event) => {
  try {
    console.log('Received EventBridge event:', JSON.stringify(event, null, 2));

    const detail = event.detail;
    const timestamp = detail.timestamp || new Date().toISOString();

    const item = {
      pk: `ORDER#${detail.orderId}`,
      sk: timestamp,
      eventType: event['detail-type'],
      source: event.source,
      orderId: detail.orderId,
      userId: detail.userId,
      symbol: detail.symbol,
      side: detail.side,
      quantity: detail.quantity,
      price: detail.price,
      status: detail.status,
      createdAt: new Date().toISOString(),
    };

    await docClient.send(
      new PutCommand({
        TableName: ORDER_EVENTS_TABLE_NAME,
        Item: item,
      })
    );

    return {
      statusCode: 200,
      body: JSON.stringify({ message: 'Audit event stored successfully' }),
    };
  } catch (error) {
    console.error('audit-order-event error', error);
    throw error;
  }
};