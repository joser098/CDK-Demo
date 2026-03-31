const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const {
  DynamoDBDocumentClient,
  GetCommand,
  UpdateCommand,
  PutCommand,
} = require('@aws-sdk/lib-dynamodb');
const { EventBridgeClient, PutEventsCommand } = require('@aws-sdk/client-eventbridge');

const ddbClient = new DynamoDBClient({});
const docClient = DynamoDBDocumentClient.from(ddbClient);
const eventBridgeClient = new EventBridgeClient({});

const ORDERS_TABLE_NAME = process.env.ORDERS_TABLE_NAME;
const PORTFOLIO_TABLE_NAME = process.env.PORTFOLIO_TABLE_NAME;

exports.handler = async (event) => {
  for (const record of event.Records) {
    try {
      const { orderId } = JSON.parse(record.body);

      const orderResult = await docClient.send(
        new GetCommand({
          TableName: ORDERS_TABLE_NAME,
          Key: { orderId },
        })
      );

      const order = orderResult.Item;
      if (!order) continue;

      await docClient.send(
        new UpdateCommand({
          TableName: ORDERS_TABLE_NAME,
          Key: { orderId },
          UpdateExpression: 'SET #status = :status, processedAt = :processedAt',
          ExpressionAttributeNames: {
            '#status': 'status',
          },
          ExpressionAttributeValues: {
            ':status': 'PROCESSING',
            ':processedAt': new Date().toISOString(),
          },
        })
      );

      await eventBridgeClient.send(
        new PutEventsCommand({
          Entries: [
            {
              Source: 'wallstreet.orders',
              DetailType: 'ORDER_PROCESSING',
              Detail: JSON.stringify({
                orderId,
                userId: order.userId,
                symbol: order.symbol,
                side: order.side,
                quantity: order.quantity,
                price: order.price,
                status: 'PROCESSING',
                timestamp: new Date().toISOString(),
              }),
            },
          ],
        })
      );

      const finalStatus = Math.random() > 0.2 ? 'COMPLETED' : 'FAILED';

      await docClient.send(
        new UpdateCommand({
          TableName: ORDERS_TABLE_NAME,
          Key: { orderId },
          UpdateExpression: 'SET #status = :status, processedAt = :processedAt',
          ExpressionAttributeNames: {
            '#status': 'status',
          },
          ExpressionAttributeValues: {
            ':status': finalStatus,
            ':processedAt': new Date().toISOString(),
          },
        })
      );

      if (finalStatus === 'COMPLETED') {
        await docClient.send(
          new PutCommand({
            TableName: PORTFOLIO_TABLE_NAME,
            Item: {
              userId: order.userId,
              symbol: order.symbol,
              quantity: order.quantity,
              updatedAt: new Date().toISOString(),
            },
          })
        );
      }

      await eventBridgeClient.send(
        new PutEventsCommand({
          Entries: [
            {
              Source: 'wallstreet.orders',
              DetailType: finalStatus === 'COMPLETED' ? 'ORDER_COMPLETED' : 'ORDER_FAILED',
              Detail: JSON.stringify({
                orderId,
                userId: order.userId,
                symbol: order.symbol,
                side: order.side,
                quantity: order.quantity,
                price: order.price,
                status: finalStatus,
                timestamp: new Date().toISOString(),
              }),
            },
          ],
        })
      );

      console.log(`Order ${orderId} processed with status ${finalStatus}`);
    } catch (error) {
      console.error('process-order error', error);
      throw error;
    }
  }
};